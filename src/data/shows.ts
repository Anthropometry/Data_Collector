/**
 * F9d calls: Show the participant openings and Close and save, on the participant row. The database
 * (private.guard_show_close) accepts openings one at a time, at most 2, and a close only with front,
 * side and back; after the close it refuses every change by the collector.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ShowApi } from '../lib/showQueue'

export function showApi(client: SupabaseClient): ShowApi {
  return {
    async setShown(participantId: string, to: number) {
      // From to − 1 only; no row changed means it is already there (a retry), which is fine.
      const { error } = await client.from('participants').update({ shown_count: to }).eq('id', participantId).eq('shown_count', to - 1).select('id')
      if (error) throw error
    },
    async close(participantId: string, at: string) {
      const { error } = await client.from('participants').update({ closed_at: at }).eq('id', participantId).is('closed_at', null).select('id')
      if (error) throw error
    },
  }
}
