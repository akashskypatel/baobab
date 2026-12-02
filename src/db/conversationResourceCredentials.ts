import { db, type ConversationResourceCredential } from './database';

export async function addConversationResourceCredential(
  conversationId: string,
  credential: Omit<ConversationResourceCredential, 'conversationId'>,
): Promise<boolean> {
  if (!conversationId.trim() || !credential.resourceId.trim() || !credential.secret.trim()) return false;
  return db.transaction('rw', db.conversations, db.conversationResourceCredentials, async () => {
    if (!await db.conversations.get(conversationId) || await db.conversationResourceCredentials.get(conversationId)) return false;
    await db.conversationResourceCredentials.add({
      conversationId,
      resourceId: credential.resourceId,
      secret: credential.secret,
    });
    return true;
  });
}

export async function getConversationResourceCredential(
  conversationId: string,
): Promise<ConversationResourceCredential | undefined> {
  if (!conversationId.trim()) return undefined;
  return db.transaction('r', db.conversations, db.conversationResourceCredentials, async () => {
    if (!await db.conversations.get(conversationId)) return undefined;
    return db.conversationResourceCredentials.get(conversationId);
  });
}

export async function removeConversationResourceCredential(conversationId: string): Promise<boolean> {
  if (!conversationId.trim()) return false;
  return db.transaction('rw', db.conversations, db.conversationResourceCredentials, async () => {
    if (!await db.conversations.get(conversationId)) return false;
    const existing = await db.conversationResourceCredentials.get(conversationId);
    if (!existing) return false;
    await db.conversationResourceCredentials.delete(conversationId);
    return true;
  });
}
