#!/usr/bin/env node
/**
 * Transcribes the client's CABYS spreadsheet into `data/cabys-source.json`.
 *
 *   node ./scripts/cabys-xlsx-to-json.mjs "../../catalogo/producto cod. cadys.xlsx"
 *
 * This script ONLY transcribes. It derives nothing: no display names, no
 * categories, no units. Those rules live in `src/utils/cabys-catalog.ts`,
 * where they are unit-tested, and are applied by the importer. Keeping the
 * two apart means the committed JSON stays a faithful, diffable record of
 * what the accountant actually sent.
 *
 * The .xlsx itself is deliberately NOT committed: a binary blob is neither
 * reviewable in a diff nor readable without a dependency the backend has no
 * other reason to carry. The generated JSON is the checked-in artifact.
 *
 * Zip and worksheet parsing are done by hand for the same reason — a one-off
 * import does not justify adding an Excel library to a commerce backend.
 */
import { readFileSync, writeFileSync } from "node:fs"
import { inflateRawSync } from "node:zlib"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const HEADER_ROW = 3 // headers on row 3, data from row 4 — per the client's file

/** Reads one member out of a zip via its central directory (sizes always correct there). */
function readZipEntries(buf) {
  const EOCD = 0x06054b50
  let eocd = -1
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 65558; i--) {
    if (buf.readUInt32LE(i) === EOCD) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error("Not a zip file: no end-of-central-directory record.")

  const count = buf.readUInt16LE(eocd + 10)
  let ptr = buf.readUInt32LE(eocd + 16)
  const entries = new Map()

  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) throw new Error("Corrupt central directory.")
    const method = buf.readUInt16LE(ptr + 10)
    const compressedSize = buf.readUInt32LE(ptr + 20)
    const nameLen = buf.readUInt16LE(ptr + 28)
    const extraLen = buf.readUInt16LE(ptr + 30)
    const commentLen = buf.readUInt16LE(ptr + 32)
    const localOffset = buf.readUInt32LE(ptr + 42)
    const name = buf.toString("utf8", ptr + 46, ptr + 46 + nameLen)

    // Local header repeats the name/extra with its own lengths — the extra
    // field is routinely a different size here than in the central directory.
    const localNameLen = buf.readUInt16LE(localOffset + 26)
    const localExtraLen = buf.readUInt16LE(localOffset + 28)
    const start = localOffset + 30 + localNameLen + localExtraLen
    const raw = buf.subarray(start, start + compressedSize)

    entries.set(name, method === 8 ? inflateRawSync(raw) : Buffer.from(raw))
    ptr += 46 + nameLen + extraLen + commentLen
  }
  return entries
}

const unescapeXml = (s) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&")

/** Concatenated <t> runs of one element — rich text splits a string across several. */
const textRuns = (xml) =>
  [...xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => unescapeXml(m[1])).join("")

function parseSharedStrings(entries) {
  const xml = entries.get("xl/sharedStrings.xml")
  if (!xml) return []
  return [...xml.toString("utf8").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textRuns(m[1]))
}

function parseSheet(entries, shared) {
  const name = [...entries.keys()].find((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
  if (!name) throw new Error("No worksheet found in the workbook.")
  const xml = entries.get(name).toString("utf8")
  const rows = []

  for (const rowMatch of xml.matchAll(/<row[^>]*\sr="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
    const rowNumber = Number(rowMatch[1])
    if (rowNumber <= HEADER_ROW) continue
    const cells = {}
    for (const cellMatch of rowMatch[2].matchAll(/<c\s([^>]*?)\/?>(?:([\s\S]*?)<\/c>)?/g)) {
      // `<c\s` already ate the leading space, so these match on a word
      // boundary — an anchored `\s` would miss the first attribute.
      const attrs = cellMatch[1]
      const body = cellMatch[2] ?? ""
      const column = /\br="([A-Z]+)\d+"/.exec(attrs)?.[1]
      if (!column) continue
      const type = /\bt="([^"]+)"/.exec(attrs)?.[1]
      const value = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1]
      if (type === "s" && value !== undefined) cells[column] = shared[Number(value)]
      else if (type === "inlineStr") cells[column] = textRuns(body)
      else if (value !== undefined) cells[column] = unescapeXml(value)
    }
    // A trailing row of empty styled cells is common; skip anything with no code.
    if (cells.A || cells.B || cells.C) rows.push({ rowNumber, cells })
  }
  return rows
}

const here = dirname(fileURLToPath(import.meta.url))
const source = process.argv[2]
if (!source) {
  console.error('Usage: node ./scripts/cabys-xlsx-to-json.mjs "<path to .xlsx>"')
  process.exit(1)
}

const entries = readZipEntries(readFileSync(resolve(process.cwd(), source)))
const shared = parseSharedStrings(entries)
const rows = parseSheet(entries, shared)

const records = rows.map(({ rowNumber, cells }) => ({
  // Kept as the literal cell text. The codes carry leading zeros, so any trip
  // through a number loses them — never parse this, never reformat it.
  row: rowNumber,
  cabys_code: cells.A ?? null,
  cabys_name: cells.B ?? null,
  iva: cells.C ?? null,
}))

const out = resolve(here, "../data/cabys-source.json")
writeFileSync(
  out,
  `${JSON.stringify(
    {
      source_file: "producto cod. cadys.xlsx",
      generated_by: "scripts/cabys-xlsx-to-json.mjs",
      note: "Verbatim transcript of the client's spreadsheet. Do not hand-edit; regenerate.",
      records,
    },
    null,
    2,
  )}\n`,
)

console.log(`Wrote ${records.length} records to ${out}`)
