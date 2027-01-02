/** Register before the bundled Tesseract worker. It needs bytes for
 * loadLanguage but expects language codes for the subsequent engine init.
 * In Tesseract.js 7.0.0 the init path joins each embedded data buffer as text.
 * Keep both stages offline and do not modify any image or recognized text. */
self.addEventListener('message', ({ data }) => {
  if (data?.action !== 'initialize' || !Array.isArray(data.payload?.langs)) return
  data.payload.langs = data.payload.langs.map((lang) => (typeof lang === 'string' ? lang : lang.code))
})
