// On-device OCR for a pump-screen photo. Free, no API key, no server: Tesseract.js downloads its
// (small) language model from a CDN the first time it runs, then caches it in the browser.
// Dynamically imported so the ~1.6 MB library and its model never load for anyone who isn't using Fuel.
import { readPumpText } from './fuelLogic'
let workerPromise = null
async function getWorker() {
  if (!workerPromise) {
    workerPromise = import('tesseract.js').then(({ createWorker }) => createWorker('eng'))
  }
  return workerPromise
}
/** blob -> { total, gallons, text }. Never throws: on any OCR failure, total/gallons come back null
 *  so the review screen just shows "couldn't read it, enter the numbers" instead of breaking the upload. */
export async function readPumpPhoto(blob) {
  try {
    const worker = await getWorker()
    const { data } = await worker.recognize(blob)
    const text = data?.text || ''
    const { total, gallons } = readPumpText(text)
    return { total, gallons, text }
  } catch {
    return { total: null, gallons: null, text: '' }
  }
}
