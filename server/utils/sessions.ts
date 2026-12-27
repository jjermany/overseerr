import { getRepository } from '@server/datasource';
import { Session } from '@server/entity/Session';
import logger from '@server/logger';

/**
 * Signs a user out everywhere by removing their stored sessions. Used when a
 * password changes, so a session opened with the old password stops working.
 * Pass the current session ID to keep the device making the change signed in.
 */
export const revokeUserSessions = async (
  userId: number,
  exceptSessionId?: string
): Promise<void> => {
  try {
    const sessionRepository = getRepository(Session);
    const sessions = await sessionRepository.find();

    const toRemove = sessions.filter((session) => {
      if (session.id === exceptSessionId) {
        return false;
      }

      try {
        return JSON.parse(session.json)?.userId === userId;
      } catch {
        return false;
      }
    });

    if (toRemove.length > 0) {
      await sessionRepository.remove(toRemove);
    }
  } catch (e) {
    logger.error('Failed to revoke user sessions', {
      label: 'Auth',
      errorMessage: (e as Error).message,
      userId,
    });
  }
};
