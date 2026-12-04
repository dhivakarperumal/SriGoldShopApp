import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

export type XlsxSheet = {
  name: string;
  rows: unknown[][];
};

const escapeXml = (value: unknown): string => {
  const entities: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;',
  };
  let escaped = '';
  for (const character of String(value ?? '')) {
    const code = character.charCodeAt(0);
    if (code === 0 || (code >= 1 && code <= 8) || code === 11 || code === 12 || (code >= 14 && code <= 31)) {
      continue;
    }
    escaped += entities[character] ?? character;
  }
  return escaped;
};

const columnName = (index: number): string => {
  let number = index + 1;
  let name = '';
  while (number > 0) {
    const remainder = (number - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    number = Math.floor((number - 1) / 26);
  }
  return name;
};

const worksheetXml = (rows: unknown[][]): string => {
  const rowXml = rows.map((row, rowIndex) => {
    const cells = row.map((value, cellColumnIndex) => {
      if (value == null || value === '') return '';
      const reference = `${columnName(cellColumnIndex)}${rowIndex + 1}`;
      if (typeof value === 'number' && Number.isFinite(value)) {
        return `<c r="${reference}"><v>${value}</v></c>`;
      }
      return `<c r="${reference}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
    }).join('');
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
      <sheetData>${rowXml}</sheetData>
    </worksheet>`;
};

export function createXlsxBytes(sheets: XlsxSheet[]): Uint8Array {
  if (!sheets.length) throw new Error('An Excel workbook must contain at least one sheet.');
  const names = new Set<string>();
  for (const sheet of sheets) {
    const name = sheet.name.trim();
    const hasInvalidCharacter = ['\\', '/', '*', '?', ':', '[', ']'].some(character => name.includes(character));
    if (!name || name.length > 31 || hasInvalidCharacter || names.has(name.toLowerCase())) {
      throw new Error(`Invalid or duplicate Excel worksheet name: ${sheet.name}`);
    }
    names.add(name.toLowerCase());
  }
  const sheetDefinitions = sheets.map((sheet, index) =>
    `<sheet name="${escapeXml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`,
  ).join('');
  const relationships = sheets.map((_, index) =>
    `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
  ).join('');
  const overrides = sheets.map((_, index) =>
    `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
  ).join('');
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
        <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
        <Default Extension="xml" ContentType="application/xml"/>
        <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
        ${overrides}
      </Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
      </Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
        xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <sheets>${sheetDefinitions}</sheets>
      </workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        ${relationships}
      </Relationships>`),
  };
  sheets.forEach((sheet, index) => {
    files[`xl/worksheets/sheet${index + 1}.xml`] = strToU8(worksheetXml(sheet.rows));
  });
  return zipSync(files, { level: 6 });
}

export function bytesToBase64(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let encoded = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index];
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    encoded += alphabet[Math.floor(first / 4)];
    encoded += alphabet[(first % 4) * 16 + Math.floor((second ?? 0) / 16)];
    encoded += second === undefined
      ? '='
      : alphabet[(second % 16) * 4 + Math.floor((third ?? 0) / 64)];
    encoded += third === undefined ? '=' : alphabet[third % 64];
  }
  return encoded;
}

export function base64ToBytes(base64: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const normalized = base64.replace(/\s/g, '');
  const bytes: number[] = [];
  let buffer = 0;
  let bitsAvailable = 0;
  for (const character of normalized) {
    if (character === '=') break;
    const value = alphabet.indexOf(character);
    if (value < 0) throw new Error('The selected Excel file has invalid base64 data.');
    buffer = buffer * 64 + value;
    bitsAvailable += 6;
    if (bitsAvailable >= 8) {
      bitsAvailable -= 8;
      const divider = 2 ** bitsAvailable;
      bytes.push(Math.floor(buffer / divider) % 256);
      buffer %= divider;
    }
  }
  return Uint8Array.from(bytes);
}

function readAttribute(attributes: string, name: string): string | undefined {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return attributes.match(new RegExp(`(?:^|\\s)${escapedName}\\s*=\\s*["']([^"']*)["']`))?.[1];
}

function decodeXml(value: string): string {
  const namedEntities: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
  };
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, valuePart: string) => {
    if (valuePart[0] !== '#') return namedEntities[valuePart.toLowerCase()] ?? entity;
    const code = valuePart[1].toLowerCase() === 'x'
      ? Number.parseInt(valuePart.slice(2), 16)
      : Number.parseInt(valuePart.slice(1), 10);
    return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
  });
}

function columnIndex(reference: string): number {
  const letters = reference.match(/^[A-Z]+/i)?.[0]?.toUpperCase();
  if (!letters) return -1;
  return [...letters].reduce(
    (index, letter) => index * 26 + letter.charCodeAt(0) - 64,
    0,
  ) - 1;
}

function normalizeZipPath(path: string): string {
  const segments: string[] = [];
  for (const segment of path.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') segments.pop();
    else segments.push(segment);
  }
  return segments.join('/');
}

export function readXlsxRows(bytes: Uint8Array, sheetName?: string): string[][] {
  const files = unzipSync(bytes);
  const readFile = (path: string) => {
    const file = files[path];
    if (!file) throw new Error('The Excel workbook is missing required worksheet data.');
    return strFromU8(file);
  };
  const workbook = readFile('xl/workbook.xml');
  const relationships = readFile('xl/_rels/workbook.xml.rels');
  const sheets = [...workbook.matchAll(/<sheet\b([^>]*)\/?>/g)];
  const selectedSheet = (sheetName
    ? sheets.find(match => readAttribute(match[1], 'name') === sheetName)
    : undefined) ?? sheets[0];
  if (!selectedSheet) throw new Error('The workbook does not contain any worksheets.');

  const relationshipId = readAttribute(selectedSheet[1], 'r:id')
    ?? readAttribute(selectedSheet[1], 'id');
  const relation = [...relationships.matchAll(/<Relationship\b([^>]*)\/?>/g)]
    .find(match => readAttribute(match[1], 'Id') === relationshipId);
  const target = relation ? readAttribute(relation[1], 'Target') : undefined;
  if (!target) throw new Error('The Excel worksheet reference is invalid.');
  const worksheetPath = normalizeZipPath(
    target.startsWith('/') ? target.slice(1) : target.startsWith('xl/') ? target : `xl/${target}`,
  );
  const worksheet = readFile(worksheetPath);
  const sharedStrings = files['xl/sharedStrings.xml']
    ? [...readFile('xl/sharedStrings.xml').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)]
      .map(match => [...match[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
        .map(text => decodeXml(text[1]))
        .join(''))
    : [];

  return [...worksheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(rowMatch => {
    const values: string[] = [];
    for (const cellMatch of rowMatch[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const index = columnIndex(readAttribute(cellMatch[1], 'r') ?? '');
      if (index < 0) continue;
      const type = readAttribute(cellMatch[1], 't');
      const body = cellMatch[2] ?? '';
      const rawValue = type === 'inlineStr'
        ? [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
          .map(text => decodeXml(text[1]))
          .join('')
        : body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1] ?? '';
      values[index] = type === 's'
        ? sharedStrings[Number(rawValue)] ?? ''
        : decodeXml(rawValue);
    }
    return values;
  });
}
