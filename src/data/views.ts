/**
 * F9 calls: the mask PNG and the face-hidden JPEG through the Worker (owner, type and size checked
 * there; practice under practice/), then the `views` row. No image, name or face goes to the
 * database; it refuses views before consent and finished measurements, and after Close and save.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ViewApi, ViewMeta } from '../lib/viewQueue'
import type { ViewName } from '../lib/set2/framing'

type FetchLike = (input: string, init: RequestInit) => Promise<Response>

const isDuplicate = (e: { code?: string; message?: string } | null) =>
  !!e && e.code === '23505' && (e.message ?? '').includes('views_participant_id_view_key')

export const viewColumns = (m: ViewMeta) => ({
  width: m.width,
  height: m.height,
  mask_bytes: m.maskBytes,
  photo_bytes: m.photoBytes,
  body_points: m.bodyPoints,
  a4_points: m.a4Points,
  a4_side: m.a4Side,
  pitch: m.pitch,
  roll: m.roll,
  zoom: m.zoom,
  tool: m.tool,
  tool_version: m.toolVersion,
  mask_meta: m.maskMeta,
  head_outline_ok: m.headOutlineOk,
  faces_detected: m.facesDetected,
  phone_model: m.phoneModel,
  taken_at: m.takenAt,
  source: m.source ?? 'camera',
  photo_taken_at: m.source === 'upload' ? (m.photoTakenAt ?? null) : null,
  photo_date_source: m.source === 'upload' ? (m.photoDateSource ?? null) : null,
})

const TYPE = { mask: 'image/png', photo: 'image/jpeg' } as const

export function viewApi(client: SupabaseClient, fetchFn: FetchLike = (i, r) => fetch(i, r)): ViewApi {
  async function token(): Promise<string> {
    const { data } = await client.auth.getSession()
    const t = data.session?.access_token
    if (!t) throw new Error('signed_out')
    return t
  }
  return {
    async upload(participantId: string, view: ViewName, part: 'mask' | 'photo', bytes: Uint8Array) {
      const res = await fetchFn(`/api/views/${participantId}/${view}/${part}`, {
        method: 'PUT',
        headers: { 'content-type': TYPE[part], authorization: `Bearer ${await token()}` },
        body: bytes as unknown as BodyInit,
      })
      if (res.status !== 201) throw new Error(`upload_${res.status}`)
    },
    async saveRow(participantId: string, view: ViewName, m: ViewMeta) {
      const { error } = await client.from('views').insert({ participant_id: participantId, view, ...viewColumns(m) })
      if (!error) return
      if (!isDuplicate(error)) throw error
      const again = await client.from('views').update(viewColumns(m)).eq('participant_id', participantId).eq('view', view).select('id')
      if (again.error) throw again.error
      if (!again.data || again.data.length !== 1) throw new Error('not_saved')
    },
  }
}
