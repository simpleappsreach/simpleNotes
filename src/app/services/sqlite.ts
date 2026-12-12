
import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import {
  CapacitorSQLite,
  SQLiteConnection,
} from '@capacitor-community/sqlite';
import type { SQLiteDBConnection } from '@capacitor-community/sqlite';

export type NoteType = 'text' | 'list' | 'checklist';

export interface NoteItem {
  id?: number;
  text: string;
  description?: string;
  checked?: boolean;
  position?: number;
}

export interface Note {
  id?: number;
  title: string;
  type: NoteType;
  content?: string;
  items?: NoteItem[];
  pinned?: boolean;
  bookmarked?: boolean;
  archived?: boolean;
  reminderAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

@Injectable({
  providedIn: 'root'
})
export class SQLiteService {

  private readonly DB_NAME = 'notesDB';

  private sqlite: SQLiteConnection;
  private db!: SQLiteDBConnection;

  private isInitialized = false;
  private initializationPromise?: Promise<void>;
  private lastGeneratedNoteId = 0;

  constructor() {
    this.sqlite = new SQLiteConnection(CapacitorSQLite);
  }

  // --------------------------------------------------
  // INITIALIZE DATABASE
  // --------------------------------------------------

  async initialize(): Promise<void> {

    if (this.isInitialized) {
      return;
    }

    if (this.initializationPromise) {
      return this.initializationPromise;
    }

    this.initializationPromise = this.initializeDatabase();

    try {
      await this.initializationPromise;
    } catch (error) {
      this.initializationPromise = undefined;
      throw error;
    }
  }

  private async initializeDatabase(): Promise<void> {

    const platform = Capacitor.getPlatform();

    // Initialize browser database storage
    if (platform === 'web') {
      await customElements.whenDefined('jeep-sqlite');
      await this.sqlite.initWebStore();
    }

    // Reuse an existing connection or create one
    const consistency = await this.sqlite.checkConnectionsConsistency();
    const connectionExists = await this.sqlite.isConnection(
      this.DB_NAME,
      false
    );

    if (consistency.result && connectionExists.result) {
      this.db = await this.sqlite.retrieveConnection(
        this.DB_NAME,
        false
      );
    } else {
      this.db = await this.sqlite.createConnection(
        this.DB_NAME,
        false,
        'no-encryption',
        1,
        false
      );
    }

    await this.db.open();

    // Create tables
    await this.db.execute(`
      CREATE TABLE IF NOT EXISTS notes (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL DEFAULT '',
        type TEXT NOT NULL,
        content TEXT DEFAULT '',
        pinned INTEGER NOT NULL DEFAULT 0,
        bookmarked INTEGER NOT NULL DEFAULT 0,
        archived INTEGER NOT NULL DEFAULT 0,
        reminder_at TEXT DEFAULT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS note_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        note_id INTEGER NOT NULL,
        text TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        checked INTEGER NOT NULL DEFAULT 0,
        position INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (note_id)
          REFERENCES notes(id)
          ON DELETE CASCADE
      );
    `);

    // Preserve existing notes while adding bookmark support.
    const noteColumns = await this.db.query('PRAGMA table_info(notes)');
    if (!noteColumns.values?.some((column) => column['name'] === 'bookmarked')) {
      await this.db.execute(
        'ALTER TABLE notes ADD COLUMN bookmarked INTEGER NOT NULL DEFAULT 0',
      );
    }

    // Add the description column to databases created before descriptions were stored.
    const itemColumns = await this.db.query('PRAGMA table_info(note_items)');
    if (!itemColumns.values?.some((column) => column['name'] === 'description')) {
      await this.db.execute(
        "ALTER TABLE note_items ADD COLUMN description TEXT NOT NULL DEFAULT ''",
      );
    }

    // Enable automatic deletion of a note's items
    await this.db.execute('PRAGMA foreign_keys = ON;');

    this.isInitialized = true;
  }

  // --------------------------------------------------
  // CREATE NOTE
  // --------------------------------------------------

  async create(note: Note): Promise<number> {

    await this.initialize();

    this.validateNote(note);

    const now = new Date().toISOString();
    const noteId = await this.generateTimestampNoteId();
    if (!Number.isSafeInteger(noteId) || noteId < 1) {
      throw new Error('Unable to generate a valid timestamp ID for the note.');
    }

    await this.db.run(
      `INSERT INTO notes
        (id, title, type, content, pinned, bookmarked, archived,
         reminder_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        noteId,
        note.title ?? '',
        note.type,
        note.content ?? '',
        note.pinned ? 1 : 0,
        note.bookmarked ? 1 : 0,
        note.archived ? 1 : 0,
        note.reminderAt ?? null,
        now,
        now
      ]
    );

    // Save list/checklist items
    if (note.type !== 'text' && note.items?.length) {
      await this.insertItems(noteId, note.items);
    }

    await this.saveIfWeb();

    return noteId;
  }

  // --------------------------------------------------
  // READ ONE NOTE OR ALL NOTES
  // --------------------------------------------------

  async read(id: number): Promise<Note | null>;
  async read(): Promise<Note[]>;
  async read(id?: number): Promise<Note | Note[] | null> {

    await this.initialize();

    let result;

    if (id !== undefined) {
      result = await this.db.query(
        'SELECT * FROM notes WHERE id = ?',
        [id]
      );
    } else {
      result = await this.db.query(`
        SELECT * FROM notes
        ORDER BY pinned DESC, updated_at DESC
      `);
    }

    const rows = result.values ?? [];

    const notes: Note[] = [];

    for (const row of rows) {
      const note = await this.mapNote(row);
      notes.push(note);
    }

    return id !== undefined ? (notes[0] ?? null) : notes;
  }

  // --------------------------------------------------
  // UPDATE NOTE
  // --------------------------------------------------

  
async update(id: number, data: Partial<Note>): Promise<void> {

  await this.initialize();

  const existing = await this.read(id);

  if (!existing) {
    throw new Error(`Note with ID ${id} was not found.`);
  }

  const updated: Note = {
    ...existing,
    ...data,
    id,
    updatedAt: new Date().toISOString()
  };

  this.validateNote(updated);

  await this.db.run(
    `UPDATE notes SET
      title = ?,
      type = ?,
      content = ?,
      pinned = ?,
      bookmarked = ?,
      archived = ?,
      reminder_at = ?,
      updated_at = ?
     WHERE id = ?`,
    [
      updated.title ?? '',
      updated.type,
      updated.content ?? '',
      updated.pinned ? 1 : 0,
      updated.bookmarked ? 1 : 0,
      updated.archived ? 1 : 0,
      updated.reminderAt ?? null,
      updated.updatedAt,
      id
    ]
  );

  // Replace items only when supplied or when changing note type
  if (data.items !== undefined || data.type !== undefined) {

    await this.db.run(
      'DELETE FROM note_items WHERE note_id = ?',
      [id]
    );

    if (updated.type !== 'text' && updated.items?.length) {
      await this.insertItems(id, updated.items);
    }
  }

  await this.saveIfWeb();
}

  async setBookmark(id: number, bookmarked: boolean): Promise<void> {
    await this.initialize();

    if (!Number.isSafeInteger(id) || id < 1) {
      throw new Error(`Invalid note ID for bookmark update: ${id}`);
    }

    const existing = await this.db.query(
      'SELECT id FROM notes WHERE id = ?',
      [id]
    );
    if (!existing.values?.length) {
      throw new Error(`Note with ID ${id} was not found.`);
    }

    await this.db.run(
      'UPDATE notes SET bookmarked = ? WHERE id = ?',
      [bookmarked ? 1 : 0, id]
    );

    await this.saveIfWeb();
  }


  // --------------------------------------------------
  // DELETE NOTE
  // --------------------------------------------------

  async delete(id: number): Promise<void> {

    await this.initialize();

    await this.db.run(
      'DELETE FROM notes WHERE id = ?',
      [id]
    );

    await this.saveIfWeb();
  }

  // --------------------------------------------------
  // SEARCH NOTES
  // --------------------------------------------------

  async search(searchText: string): Promise<Note[]> {

    await this.initialize();

    const term = `%${searchText.trim()}%`;

    const result = await this.db.query(
      `SELECT DISTINCT notes.*
       FROM notes
       LEFT JOIN note_items
         ON notes.id = note_items.note_id
       WHERE notes.title LIKE ?
          OR notes.content LIKE ?
          OR note_items.text LIKE ?
       ORDER BY notes.pinned DESC, notes.updated_at DESC`,
      [term, term, term]
    );

    const notes: Note[] = [];

    for (const row of result.values ?? []) {
      notes.push(await this.mapNote(row));
    }

    return notes;
  }

  // --------------------------------------------------
  // UPDATE CHECKLIST ITEM
  // --------------------------------------------------

  async updateItem(
    itemId: number,
    data: Partial<NoteItem>
  ): Promise<void> {

    await this.initialize();

    const current = await this.db.query(
      'SELECT * FROM note_items WHERE id = ?',
      [itemId]
    );

    if (!current.values?.length) {
      throw new Error(`Item with ID ${itemId} was not found.`);
    }

    const item = current.values[0];

    await this.db.run(
      `UPDATE note_items
       SET text = ?, description = ?, checked = ?, position = ?
       WHERE id = ?`,
      [
        data.text ?? item['text'],
        data.description ?? item['description'] ?? '',
        data.checked === undefined
          ? item['checked']
          : data.checked ? 1 : 0,
        data.position ?? item['position'],
        itemId
      ]
    );

    await this.updateParentTimestamp(Number(item['note_id']));
    await this.saveIfWeb();
  }

  // --------------------------------------------------
  // DELETE INDIVIDUAL LIST/CHECKLIST ITEM
  // --------------------------------------------------

  async deleteItem(itemId: number): Promise<void> {

    await this.initialize();

    const result = await this.db.query(
      'SELECT note_id FROM note_items WHERE id = ?',
      [itemId]
    );

    if (!result.values?.length) {
      return;
    }

    const noteId = Number(result.values[0]['note_id']);

    await this.db.run(
      'DELETE FROM note_items WHERE id = ?',
      [itemId]
    );

    await this.updateParentTimestamp(noteId);
    await this.saveIfWeb();
  }

  // --------------------------------------------------
  // CLEAR COMPLETED CHECKLIST ITEMS
  // --------------------------------------------------

  async clearCompletedItems(noteId: number): Promise<void> {

    await this.initialize();

    await this.db.run(
      `DELETE FROM note_items
       WHERE note_id = ? AND checked = 1`,
      [noteId]
    );

    await this.updateParentTimestamp(noteId);
    await this.saveIfWeb();
  }

  // --------------------------------------------------
  // PRIVATE HELPERS
  // --------------------------------------------------

  private async generateTimestampNoteId(): Promise<number> {
    let candidate = Math.max(Date.now(), this.lastGeneratedNoteId + 1);

    while (true) {
      this.lastGeneratedNoteId = candidate;
      const result = await this.db.query(
        'SELECT 1 FROM notes WHERE id = ?',
        [candidate]
      );
      if (!result.values?.length) {
        return candidate;
      }

      candidate = Math.max(Date.now(), candidate + 1);
    }
  }

  private async mapNote(row: any): Promise<Note> {

    const note: Note = {
      id: Number(row['id']),
      title: row['title'],
      type: row['type'] as NoteType,
      content: row['content'] ?? '',
      pinned: Boolean(row['pinned']),
      bookmarked: Boolean(row['bookmarked']),
      archived: Boolean(row['archived']),
      reminderAt: row['reminder_at'] ?? null,
      createdAt: row['created_at'],
      updatedAt: row['updated_at']
    };

    if (note.type !== 'text') {

      const result = await this.db.query(
        `SELECT * FROM note_items
         WHERE note_id = ?
         ORDER BY position ASC, id ASC`,
        [note.id]
      );

      note.items = (result.values ?? []).map(item => ({
        id: Number(item['id']),
        text: item['text'],
        description: item['description'] ?? '',
        checked: Boolean(item['checked']),
        position: Number(item['position'])
      }));
    }

    return note;
  }

  private async insertItems(
    noteId: number,
    items: NoteItem[]
  ): Promise<void> {

    for (let index = 0; index < items.length; index++) {

      const item = items[index];

      await this.db.run(
        `INSERT INTO note_items
        (note_id, text, description, checked, position)
       VALUES (?, ?, ?, ?, ?)`,
        [
          noteId,
          item.text,
        item.description ?? '',
          item.checked ? 1 : 0,
          item.position ?? index
        ]
      );
    }
  }

  private async updateParentTimestamp(noteId: number): Promise<void> {

    await this.db.run(
      'UPDATE notes SET updated_at = ? WHERE id = ?',
      [new Date().toISOString(), noteId]
    );
  }

  private validateNote(note: Note): void {

    if (!['text', 'list', 'checklist'].includes(note.type)) {
      throw new Error('Invalid note type.');
    }

  }

  private async saveIfWeb(): Promise<void> {

    if (Capacitor.getPlatform() === 'web') {
      await this.sqlite.saveToStore(this.DB_NAME);
    }
  }

  // --------------------------------------------------
  // CLOSE DATABASE
  // --------------------------------------------------

  async close(): Promise<void> {

    if (!this.isInitialized) {
      return;
    }

    await this.db.close();
    await this.sqlite.closeConnection(this.DB_NAME, false);

    this.isInitialized = false;
    this.initializationPromise = undefined;
  }
}
