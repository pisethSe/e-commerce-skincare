const MAX_QR_IMAGE_BYTES = 2 * 1024 * 1024
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp'])

function imageType(bytes: Buffer): string | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png'
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp'
  }
  return null
}

function toImageDataUrl(bytes: Buffer): string {
  if (bytes.byteLength > MAX_QR_IMAGE_BYTES) {
    throw new Error('ABA PayWay QR image exceeds the size limit')
  }

  const type = imageType(bytes)
  if (!type) {
    throw new Error('ABA PayWay returned invalid QR image data')
  }
  return `data:${type};base64,${bytes.toString('base64')}`
}

export async function resolvePaymentQrImage(
  image: string,
  apiBase: string,
  fetchImage: typeof fetch = fetch,
): Promise<string> {
  const dataUrlMatch = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(image)
  if (dataUrlMatch) {
    return toImageDataUrl(Buffer.from(dataUrlMatch[2], 'base64'))
  }

  if (/^[A-Za-z0-9+/]+={0,2}$/.test(image)) {
    return toImageDataUrl(Buffer.from(image, 'base64'))
  }

  const baseUrl = new URL(apiBase)
  const imageUrl = new URL(image, `${baseUrl.origin}/`)
  const isGatewayHost =
    imageUrl.hostname === baseUrl.hostname || imageUrl.hostname.endsWith(`.${baseUrl.hostname}`)
  if (imageUrl.protocol === 'http:' && isGatewayHost) {
    imageUrl.protocol = 'https:'
  }
  if (
    imageUrl.protocol !== 'https:' ||
    !isGatewayHost ||
    (imageUrl.port !== '' && imageUrl.port !== '443') ||
    imageUrl.username ||
    imageUrl.password
  ) {
    throw new Error('ABA PayWay returned an unsupported QR image URL')
  }

  const response = await fetchImage(imageUrl, { redirect: 'error' })
  if (!response.ok) {
    throw new Error(`ABA PayWay QR image request failed (${response.status})`)
  }

  const contentLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(contentLength) && contentLength > MAX_QR_IMAGE_BYTES) {
    throw new Error('ABA PayWay QR image exceeds the size limit')
  }

  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.byteLength > MAX_QR_IMAGE_BYTES) {
    throw new Error('ABA PayWay QR image exceeds the size limit')
  }

  const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
  const actualType = imageType(bytes)
  if (!contentType || !ALLOWED_IMAGE_TYPES.has(contentType) || contentType !== actualType) {
    throw new Error('ABA PayWay returned an invalid QR image format')
  }
  return toImageDataUrl(bytes)
}
