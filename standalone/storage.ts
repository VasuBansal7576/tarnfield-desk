import { DeskError } from '../domain/model'

type Image = { serial: number; bytes: Uint8Array }
const retry = () =>
  new DeskError('The local workspace changed. Refresh the page to see the current file.', 409)
export function connect(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1)
    req.onupgradeneeded = () => req.result.createObjectStore('desk')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(retry())
  })
}
export function readImage(db: IDBDatabase): Promise<Image | undefined> {
  return new Promise((resolve, reject) => {
    const t = db.transaction('desk', 'readonly')
    const request = t.objectStore('desk').get('current')
    t.oncomplete = () => resolve(request.result)
    t.onabort = () => reject(t.error)
  })
}

/** Check the version and put the complete image within one IndexedDB
 * transaction. A stale tab cannot replace another tab's work. */
export function saveImage(db: IDBDatabase, serial: number, bytes: Uint8Array): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = db.transaction('desk', 'readwrite')
    const desk = t.objectStore('desk')
    const request = desk.get('current')
    let stale = false
    request.onsuccess = () => {
      const current: Image | undefined = request.result
      if ((current?.serial ?? 0) !== serial) {
        stale = true
        t.abort()
        return
      }
      try {
        desk.put({ serial: serial + 1, bytes }, 'current')
      } catch {
        t.abort()
      }
    }
    t.oncomplete = () => resolve()
    t.onabort = () =>
      reject(
        stale
          ? retry()
          : new DeskError(
              'The browser could not save this change. Check storage space or use the installed desk.',
              507,
            ),
      )
  })
}
