import Tesseract from 'tesseract.js';

export type OCRResult = {
  text: string;
  confidence: number;
  error?: string;
};

/**
 * Extract text from an image using Tesseract.js OCR
 * @param imageUri - URI of the image to process
 * @returns OCR result with extracted text and confidence score
 */
export async function extractTextFromImage(imageUri: string): Promise<OCRResult> {
  try {
    console.log('Starting OCR for image:', imageUri);
    
    const result = await Tesseract.recognize(
      imageUri,
      'eng', // English language
      {
        logger: (m: any) => {
          if (m.status === 'recognizing text') {
            console.log(`OCR Progress: ${(m.progress * 100).toFixed(0)}%`);
          }
        },
      }
    );
    
    console.log('OCR completed with confidence:', result.data.confidence);
    
    return {
      text: result.data.text,
      confidence: result.data.confidence,
    };
  } catch (error) {
    console.error('OCR Error:', error);
    return {
      text: '',
      confidence: 0,
      error: error instanceof Error ? error.message : 'OCR failed',
    };
  }
}

const MONTHS: Record<string, string> = {
  JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06',
  JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12',
};

function parseAllDates(text: string): { dmy: string; ts: number; index: number }[] {
  const out: { dmy: string; ts: number; index: number }[] = [];
  const push = (dd: number, mm: number, yyyy: number, index: number) => {
    if (yyyy < 1940 || yyyy > 2099 || mm < 1 || mm > 12 || dd < 1 || dd > 31) return;
    const dt = new Date(yyyy, mm - 1, dd);
    if (dt.getFullYear() !== yyyy || dt.getMonth() !== mm - 1 || dt.getDate() !== dd) return;
    const dmy = `${String(dd).padStart(2, '0')}-${String(mm).padStart(2, '0')}-${yyyy}`;
    out.push({ dmy, ts: dt.getTime(), index });
  };
  for (const m of text.matchAll(/\b(\d{2})[-/.](\d{2})[-/.](\d{4})\b/g)) {
    push(Number(m[1]), Number(m[2]), Number(m[3]), m.index ?? 0);
  }
  for (const m of text.matchAll(/\b(\d{2})[-\s](JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[-\s](\d{4})\b/g)) {
    push(Number(m[1]), Number(MONTHS[m[2]]), Number(m[3]), m.index ?? 0);
  }
  return out;
}

/**
 * Extract driving licence information from OCR text (supports Indian Sarathi/Parivahan & state formats).
 */
export function extractLicenceInfo(ocrText: string) {
  const text = ocrText.toUpperCase();

  // Extract Indian DL number: e.g. KA01 20200001234, AP-02-20200001234, DL-0420110149646, MH12/2018/0012345
  const dlMatch =
    text.match(/\b([A-Z]{2})[\s\-\/]?(\d{2})[\s\-\/]?((?:19|20)\d{2})[\s\-\/]?(\d{6,8})\b/) ||
    text.match(/\b([A-Z]{2}\d{2}[A-Z0-9]{9,13})\b/);
  const licenceNo = dlMatch ? (dlMatch.length >= 5 ? `${dlMatch[1]}${dlMatch[2]}${dlMatch[3]}${dlMatch[4]}` : dlMatch[1].replace(/[\s\-\/]/g, '')) : null;

  // Extract expiry / valid-till date (avoid confusing DOB or Issue Date with Expiry Date)
  const dates = parseAllDates(text);
  let expiry: string | null = null;
  const valKeyword = text.match(/(?:VALID\s*(?:TILL|UPTO|UP\s*TO)?|VALIDITY|EXPIRY|EXP|NT|TR)[^\n\r\d]{0,20}(\d{2}[-/.]\d{2}[-/.]\d{4}|\d{2}[-\s](?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[-\s]\d{4})/);
  if (valKeyword) {
    const kwDates = parseAllDates(valKeyword[1]);
    if (kwDates.length) expiry = kwDates[0].dmy;
  }
  if (!expiry && dates.length) {
    // Expiry is reliably the latest date printed on an Indian Driving Licence
    dates.sort((a, b) => b.ts - a.ts);
    expiry = dates[0].dmy;
  }

  // Extract name (look for NAME label first, then fallback to first clean line)
  const nameMatch = text.match(/\bNAME\s*[:\-]?\s*([A-Z][A-Z\s\.]{2,40})/);
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l.length > 2);
  const name = (nameMatch ? nameMatch[1] : lines[0] ?? '').replace(/[^A-Z\s]/g, '').trim() || null;

  // Extract vehicle class (MCWG, LMV, etc.)
  const vehicleClassMatch = text.match(/\b(MCWG|MCWOG|LMV(?:-NT|-TR)?|MGV|HMV|HGMV|HPMV|TRANS|TRAILER)\b/i);
  const vehicleClass = vehicleClassMatch ? vehicleClassMatch[0].toUpperCase() : null;

  return {
    licenceNo,
    expiry,
    name,
    vehicleClass,
  };
}

const KNOWN_VEHICLES = [
  'MARUTI SUZUKI', 'MARUTI', 'HYUNDAI', 'TATA', 'MAHINDRA', 'TOYOTA', 'HONDA', 'KIA',
  'MG', 'SKODA', 'VOLKSWAGEN', 'RENAULT', 'NISSAN', 'FORCE', 'CHEVROLET', 'FORD',
  'INNOVA CRYSTA', 'INNOVA', 'DZIRE', 'SWIFT', 'ERTIGA', 'BALENO', 'WAGON R', 'BREZZA',
  'CRETA', 'VERNA', 'VENUE', 'I20', 'I10', 'NEXON', 'TIAGO', 'ALTROZ', 'HARRIER', 'SAFARI',
  'SCORPIO', 'BOLERO', 'XUV700', 'XUV500', 'XUV300', 'CITY', 'AMAZE', 'ETIOS', 'FORTUNER',
  'SELTOS', 'CARENS', 'SONET', 'KWID', 'TRIBER', 'KIGER', 'MAGNITE',
];

/**
 * Extract RC information from OCR text (supports Indian registration numbers & vehicle maker/model).
 */
export function extractRCInfo(ocrText: string) {
  const text = ocrText.toUpperCase();

  // Extract Indian RC number: e.g. KA01AB1234, AP 39 AB 1234, MH-12-DE-1433, DL 01 C AB 1234
  const rcMatch = text.match(/\b([A-Z]{2})[\s\-]?(\d{2})[\s\-]?([A-Z]{1,3})[\s\-]?(\d{4})\b/);
  const rcNo = rcMatch ? `${rcMatch[1]}${rcMatch[2]}${rcMatch[3]}${rcMatch[4]}` : null;

  const dates = parseAllDates(text);
  const regDate = dates.length ? dates[0].dmy : null;

  const vehicleClassMatch = text.match(/\b(MCWG|LMV|MGV|HMV|TRAILER)\b/i);
  const vehicleClass = vehicleClassMatch ? vehicleClassMatch[0].toUpperCase() : null;

  const fuelMatch = text.match(/\b(PETROL|DIESEL|CNG|ELECTRIC|LPG)\b/i);
  const fuelType = fuelMatch ? fuelMatch[0].toUpperCase() : null;

  // Try to detect vehicle make/model
  let vehicleName: string | null = null;
  const makerMatch = text.match(/(?:MAKER'?S?\s*NAME|MODEL|VEHICLE\s*NAME)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\s\-]{2,32})/);
  if (makerMatch) {
    vehicleName = makerMatch[1].trim().replace(/\s+/g, ' ');
  } else {
    const found = KNOWN_VEHICLES.filter((v) => text.includes(v));
    if (found.length) vehicleName = found.slice(0, 2).join(' ');
  }

  return {
    rcNo,
    regDate,
    vehicleClass,
    fuelType,
    vehicleName,
  };
}

/** Format 12-digit Aadhaar number as "XXXX XXXX XXXX" while typing. */
export function aadhaarMask(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 12);
  return [d.slice(0, 4), d.slice(4, 8), d.slice(8, 12)].filter(Boolean).join(' ');
}

/**
 * Extract Aadhaar card details (12-digit Aadhaar number, DOB, name) from OCR text.
 */
export function extractAadhaarInfo(ocrText: string) {
  const text = ocrText.toUpperCase();
  // Match 12-digit Indian Aadhaar number starting with 2-9 (grouped 4-4-4 or continuous)
  const m =
    text.match(/\b([2-9]\d{3})[\s\-]?(\d{4})[\s\-]?(\d{4})\b/) ||
    text.match(/([2-9]\d{11})/);
  const aadhaarNo = m ? (m.length >= 4 ? `${m[1]} ${m[2]} ${m[3]}` : aadhaarMask(m[1])) : null;

  const dobMatch = text.match(/(?:DOB|DATE\s*OF\s*BIRTH|YOB)\s*[:\-]?\s*(\d{2}[-/.]\d{2}[-/.]\d{4})/);
  const dob = dobMatch ? dobMatch[1].replace(/[/.]/g, '-') : null;

  return { aadhaarNo, dob };
}
