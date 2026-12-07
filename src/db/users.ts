import { db, isCloudSqlConfigured } from './index.ts';
import { users } from './schema.ts';
import {
  isSupabaseConfigured,
  isSupabaseTableMissingError,
  supabaseFetch,
} from '../services/supabaseInventory.ts';

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string | null,
  photoUrl?: string | null
) {
  if (!isCloudSqlConfigured()) {
    if (!isSupabaseConfigured()) {
      return {
        uid,
        email,
        displayName: displayName ?? null,
        photoUrl: photoUrl ?? null,
      };
    }

    try {
      const rows = await supabaseFetch<
        {
          uid: string;
          email: string;
          display_name: string | null;
          photo_url: string | null;
        }[]
      >('app_users?on_conflict=uid', {
        method: 'POST',
        headers: {
          Prefer: 'resolution=merge-duplicates,return=representation',
        },
        body: JSON.stringify({
          uid,
          email,
          display_name: displayName ?? null,
          photo_url: photoUrl ?? null,
        }),
      });
      const row = rows?.[0];
      return {
        uid: row?.uid ?? uid,
        email: row?.email ?? email,
        displayName: row?.display_name ?? displayName ?? null,
        photoUrl: row?.photo_url ?? photoUrl ?? null,
      };
    } catch (error) {
      if (isSupabaseTableMissingError(error)) {
        return {
          uid,
          email,
          displayName: displayName ?? null,
          photoUrl: photoUrl ?? null,
        };
      }
      console.error('Failed to upsert Supabase user:', error);
      throw new Error('Failed to synchronize user profile.', { cause: error });
    }
  }

  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName ?? null,
        photoUrl: photoUrl ?? null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName: displayName ?? null,
          photoUrl: photoUrl ?? null,
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Failed to upsert user:', error);
    throw new Error('Failed to synchronize user profile.', { cause: error });
  }
}
