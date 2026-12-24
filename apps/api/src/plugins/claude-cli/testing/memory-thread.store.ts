import type {
  StoredImage,
  StoredMessage,
  ThreadDoc,
  ThreadStore,
} from '../thread.store';

/** ThreadStore without MongoDB, for tests. Copies on the way in and out, like a database. */
export class MemoryThreadStore implements Pick<ThreadStore, keyof ThreadStore> {
  private active = false;
  private readonly docs = new Map<string, ThreadDoc>();

  private images: StoredImage[] = [];

  addImages(images: StoredImage[]) {
    this.images.push(...images);
    return Promise.resolve();
  }
  getImages(ids: string[]) {
    return Promise.resolve(
      ids.flatMap((id) => this.images.find((image) => image._id === id) ?? []),
    );
  }
  isActive() {
    return Promise.resolve(this.active);
  }
  setActive(active: boolean) {
    this.active = active;
    return Promise.resolve();
  }
  list() {
    return Promise.resolve(
      [...this.docs.values()]
        .map((d) => ({ id: d._id, title: d.title, updatedAt: d.updatedAt }))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    );
  }
  get(id: string) {
    const doc = this.docs.get(id);
    return Promise.resolve(doc ? structuredClone(doc) : null);
  }
  create(doc: ThreadDoc) {
    this.docs.set(doc._id, structuredClone(doc));
    return Promise.resolve();
  }
  append(
    id: string,
    message: StoredMessage,
    set: Partial<Pick<ThreadDoc, 'sessionId' | 'article'>> = {},
  ) {
    const doc = this.docs.get(id);
    if (doc) {
      doc.messages.push(structuredClone(message));
      Object.assign(doc, set, { updatedAt: message.createdAt });
    }
    return Promise.resolve();
  }
  removeMessage(id: string, messageId: string) {
    const doc = this.docs.get(id);
    if (doc) doc.messages = doc.messages.filter((m) => m.id !== messageId);
    return Promise.resolve();
  }
  setArticleId(id: string, messageId: string, articleId: number) {
    const message = this.docs.get(id)?.messages.find((m) => m.id === messageId);
    if (message) message.articleId = articleId;
    return Promise.resolve();
  }
  delete(id: string) {
    this.docs.delete(id);
    this.images = this.images.filter((image) => image.threadId !== id);
    return Promise.resolve();
  }
}
