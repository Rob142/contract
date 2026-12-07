const SMALL_ENOUGH_BYTES = 140 * 1024

function jpgNameFor(originalName: string): string {
  const dot = originalName.lastIndexOf('.')
  const stem = dot > 0 ? originalName.slice(0, dot) : originalName
  return `${stem}.jpg`
}

function loadHtmlImage(file: File): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; close: () => void }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        close: () => URL.revokeObjectURL(url),
      })
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('image_load_failed'))
    }
    img.src = url
  })
}

/**
 * 셀렉용 미리보기 이미지를 브라우저에서 긴 변 maxDim px 이하의 경량 JPEG로 축소한다.
 * 이미 작거나(140KB 이하) Canvas를 지원하지 않는 환경이면 원본 파일을 그대로 반환한다.
 */
export async function resizePhotoPreview(file: File, maxDim = 600, quality = 0.78): Promise<File> {
  if (file.size <= SMALL_ENOUGH_BYTES || typeof document === 'undefined') {
    return file
  }
  try {
    let source: {
      width: number
      height: number
      draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
      close: () => void
    }
    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(file)
      source = {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        close: () => bitmap.close(),
      }
    } else {
      source = await loadHtmlImage(file)
    }

    try {
      const longest = Math.max(source.width, source.height, 1)
      const scale = longest > maxDim ? maxDim / longest : 1
      const width = Math.max(1, Math.round(source.width * scale))
      const height = Math.max(1, Math.round(source.height * scale))
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) return file
      source.draw(ctx, width, height)
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((out) => resolve(out), 'image/jpeg', quality),
      )
      if (!blob || blob.size >= file.size) return file
      return new File([blob], jpgNameFor(file.name), { type: 'image/jpeg', lastModified: file.lastModified })
    } finally {
      source.close()
    }
  } catch {
    return file
  }
}
