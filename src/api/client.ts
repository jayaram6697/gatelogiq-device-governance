export class ApiError extends Error {
  public readonly status: number

  constructor(
    message: string,
    status: number,
  ) {
    super(message)
    this.status = status
  }
}

let accessToken: string | null = null

export function setApiAccessToken(token: string | null) {
  accessToken = token
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json')
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const response = await fetch(`${import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:5101'}${path}`, {
    ...init,
    headers,
  })

  if (!response.ok) {
    let detail = `Request failed (${response.status})`
    try {
      const body = await response.json() as { detail?: string; title?: string }
      detail = body.detail ?? body.title ?? detail
    } catch {
      detail = await response.text().catch(() => detail)
    }
    throw new ApiError(detail, response.status)
  }

  if (response.status === 204) return undefined as T
  return await response.json() as T
}
