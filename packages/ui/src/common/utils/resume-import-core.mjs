export const SUPPORTED_RESUME_TEXT_EXTENSIONS = ['.txt', '.md', '.markdown', '.docx', '.pptx', '.pdf']
export const SUPPORTED_RESUME_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp']
export const SUPPORTED_RESUME_EXTENSIONS = [
  ...SUPPORTED_RESUME_TEXT_EXTENSIONS,
  ...SUPPORTED_RESUME_IMAGE_EXTENSIONS
]
export const MAX_IMPORT_FILE_COUNT = 1
export const MAX_IMPORT_FILE_SIZE = 20 * 1024 * 1024
export const MAX_IMPORT_TEXT_CHARS = 60_000
export const MAX_IMPORT_IMAGE_COUNT = 1

export function extensionOf(name) {
  const match = String(name ?? '').match(/\.[^.]+$/)
  return (match?.[0] ?? '').toLowerCase()
}

export function isSupportedResumeFile(name) {
  return SUPPORTED_RESUME_EXTENSIONS.includes(extensionOf(name))
}

export function isImageResumeFile(name) {
  return SUPPORTED_RESUME_IMAGE_EXTENSIONS.includes(extensionOf(name))
}

export function resumeAliasFromFileName(name, fallback) {
  const base = String(name ?? '').replace(/\.[^.]+$/, '').trim()
  return base ? base.slice(0, 30) : fallback
}
