// /home/claude/cargoflow/src/lib/photos.ts
import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export const PHOTO_BUCKET = 'parcel-photos'
export const MAX_PHOTOS = 6

/** Downscale camera photos to max 1600px JPEG so uploads stay small. */
export async function compressImage(file: File, max = 1600, quality = 0.8): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file
  const img = await createImageBitmap(file).catch(() => null)
  if (!img) return file
  const scale = Math.min(1, max / Math.max(img.width, img.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.width * scale)
  canvas.height = Math.round(img.height * scale)
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
  return new Promise((res) => canvas.toBlob((b) => res(b ?? file), 'image/jpeg', quality))
}

export async function uploadPhotos(shipmentId: string, files: File[]): Promise<string[]> {
  const paths: string[] = []
  for (const f of files) {
    const blob = await compressImage(f)
    const path = `${shipmentId}/${crypto.randomUUID()}.jpg`
    const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: 'image/jpeg' })
    if (error) throw error
    paths.push(path)
  }
  return paths
}

/** Signed URLs for private photo paths (valid 1 hour). */
export function usePhotoUrls(paths: string[] | null | undefined, bucket: string = PHOTO_BUCKET) {
  const [urls, setUrls] = useState<Record<string, string>>({})
  const key = (paths ?? []).join('|')
  useEffect(() => {
    if (!paths?.length) { setUrls({}); return }
    supabase.storage.from(bucket).createSignedUrls(paths, 3600).then(({ data }) => {
      const m: Record<string, string> = {}
      data?.forEach((d) => { if (d.path && d.signedUrl) m[d.path] = d.signedUrl })
      setUrls(m)
    })
  }, [key, bucket]) // eslint-disable-line react-hooks/exhaustive-deps
  return urls
}