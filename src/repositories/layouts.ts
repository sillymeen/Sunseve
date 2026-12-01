import { pool, withTransaction } from '../db/pool.js';
import { ForbiddenError, NotFoundError } from '../domain/errors.js';

export async function getLayout(eventId: string, actorId: string): Promise<unknown> {
  const result = await pool.query(`SELECT l.event_id AS "eventId", COALESCE(jsonb_agg(jsonb_build_object('eventFieldId', i.event_field_id, 'slot', i.slot, 'x', i.x, 'y', i.y, 'zIndex', i.z_index) ORDER BY i.slot, i.y, i.x, i.z_index) FILTER (WHERE i.event_field_id IS NOT NULL), '[]'::jsonb) AS items FROM sunseve.event_layouts l JOIN sunseve.events e ON e.id = l.event_id LEFT JOIN sunseve.event_layout_items i ON i.event_layout_id = l.event_id WHERE l.event_id = $1 AND e.state <> 'soft_deleted' AND (e.owner_id = $2 OR e.visibility = 'public') GROUP BY l.event_id`, [eventId, actorId]);
  return result.rows[0] ?? { eventId, items: [] };
}

export async function replaceLayout(eventId: string, actorId: string, items: Array<{ eventFieldId: string; slot: string; x: number; y: number; zIndex?: number }>): Promise<unknown> {
  return withTransaction(async (client) => {
    const event = await client.query<{ owner_id: string }>('SELECT owner_id FROM sunseve.events WHERE id = $1 AND state <> \'soft_deleted\'', [eventId]);
    if (!event.rows[0]) throw new NotFoundError('event not found');
    if (event.rows[0].owner_id !== actorId) throw new ForbiddenError();
    await client.query('INSERT INTO sunseve.event_layouts (event_id) VALUES ($1) ON CONFLICT (event_id) DO NOTHING', [eventId]);
    await client.query('DELETE FROM sunseve.event_layout_items WHERE event_layout_id = $1', [eventId]);
    for (const item of items) await client.query('INSERT INTO sunseve.event_layout_items (event_layout_id, event_field_id, slot, x, y, z_index) VALUES ($1, $2, $3, $4, $5, $6)', [eventId, item.eventFieldId, item.slot, item.x, item.y, item.zIndex ?? 0]);
    return getLayout(eventId, actorId);
  });
}
