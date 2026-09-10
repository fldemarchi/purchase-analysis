import { useRef, useState } from 'react'

const MAX_WIDTH_PX = 480
const JPEG_QUALITY = 0.75

/** Lee un archivo de imagen, lo achica a MAX_WIDTH_PX y lo re-codifica como JPEG liviano. */
function resizeImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error ?? new Error('No se pudo leer el archivo'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('No se pudo leer la imagen'))
      img.onload = () => {
        const scale = Math.min(1, MAX_WIDTH_PX / img.width)
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(img.width * scale))
        canvas.height = Math.max(1, Math.round(img.height * scale))
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          reject(new Error('Este navegador no soporta procesar imágenes'))
          return
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', JPEG_QUALITY))
      }
      img.src = reader.result as string
    }
    reader.readAsDataURL(file)
  })
}

export default function PropertyPhotos({
  photos,
  onChange,
}: {
  photos: string[]
  onChange: (photos: string[]) => void
}) {
  const [urlInput, setUrlInput] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  function addUrl() {
    const trimmed = urlInput.trim()
    if (!trimmed) return
    onChange([...photos, trimmed])
    setUrlInput('')
    setError(null)
  }

  function removeAt(index: number) {
    onChange(photos.filter((_, i) => i !== index))
  }

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return
    setBusy(true)
    setError(null)
    try {
      const resized = await Promise.all(Array.from(files).map(resizeImageFile))
      onChange([...photos, ...resized])
    } catch {
      setError('No se pudo procesar alguna imagen. Probá con otro archivo.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      {photos.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-2 mb-2">
          {photos.map((src, i) => (
            <div key={i} className="relative shrink-0 group">
              <img
                src={src}
                alt={`Foto ${i + 1}`}
                className="w-24 h-20 object-cover rounded-md border border-slate-200 cursor-pointer bg-slate-100"
                onClick={() => window.open(src, '_blank', 'noopener,noreferrer')}
              />
              <button
                onClick={() => removeAt(i)}
                title="Quitar foto"
                className="absolute -top-1.5 -right-1.5 flex items-center justify-center bg-slate-800 text-white rounded-full w-5 h-5 text-xs opacity-0 group-hover:opacity-100 transition-opacity"
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2 items-center">
        <input
          type="text"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') addUrl()
          }}
          placeholder="Pegar URL de una foto..."
          className="flex-1 min-w-[160px] rounded-md border border-slate-300 px-2.5 py-1.5 text-sm outline-none focus:border-slate-500"
        />
        <button onClick={addUrl} className="rounded-md border border-slate-300 text-xs px-2.5 py-1.5 hover:bg-slate-100">
          + URL
        </button>
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
          className="rounded-md border border-slate-300 text-xs px-2.5 py-1.5 hover:bg-slate-100 disabled:opacity-50"
        >
          {busy ? 'Procesando...' : 'Subir archivo'}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files)
            e.target.value = ''
          }}
        />
      </div>
      {error && <p className="text-xs text-red-600 mt-1">{error}</p>}
      <p className="text-[11px] text-slate-400 mt-1">
        Las URLs no ocupan espacio local. Los archivos subidos se comprimen antes de guardarse en tu navegador
        (localStorage) — evitá subir demasiadas si vas a cargar muchas propiedades.
      </p>
    </div>
  )
}
