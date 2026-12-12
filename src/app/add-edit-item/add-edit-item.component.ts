import { Component, ViewChild, inject } from '@angular/core';
import type { OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import {
  AlertController,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonModal,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import { add, arrowBack, trashOutline } from 'ionicons/icons';

import type { Note, NoteItem, NoteType } from '../services/sqlite';
import { SQLiteService } from '../services/sqlite';

export interface ListItemRow {
  item: string;
  description: string;
}

export interface ChecklistItemRow extends ListItemRow {
  checked: boolean;
}

const TYPE_TITLES: Record<NoteType, string> = {
  text: 'Add Text Note',
  list: 'Add List Note',
  checklist: 'Add Checklist Note',
};

const EMPTY_LIST_ITEM: ListItemRow = { item: '', description: '' };
const EMPTY_CHECKLIST_ITEM: ChecklistItemRow = {
  ...EMPTY_LIST_ITEM,
  checked: false,
};

@Component({
  selector: 'app-add-edit-item',
  templateUrl: './add-edit-item.component.html',
  styleUrls: ['./add-edit-item.component.scss'],
  imports: [
    FormsModule,
    IonButton,
    IonButtons,
    IonContent,
    IonHeader,
    IonIcon,
    IonModal,
    IonTitle,
    IonToolbar,
  ],
})
export class AddEditItemComponent implements OnInit, OnDestroy {
  @ViewChild('deleteModal') deleteModal?: IonModal;

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly sqlite = inject(SQLiteService);
  private readonly alertController = inject(AlertController);

  noteId?: number;
  noteType: NoteType = 'text';
  noteName = '';
  pageTitle = TYPE_TITLES.text;
  noteText = '';
  listItems: ListItemRow[] = [{ ...EMPTY_LIST_ITEM }];
  checklistItems: ChecklistItemRow[] = [{ ...EMPTY_CHECKLIST_ITEM }];
  hasListItems = true;
  hasChecklistItems = true;
  isAddListDisabled = true;
  isAddChecklistDisabled = true;
  private isInitializing = true;
  private isDeleting = false;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private saveQueue: Promise<void> = Promise.resolve();

  constructor() {
    addIcons({ add, arrowBack, trashOutline });
  }

  async ngOnInit(): Promise<void> {
    const type = this.route.snapshot.paramMap.get('type');
    this.noteType =
      type === 'list' || type === 'checklist' ? type : 'text';
    this.noteName = this.route.snapshot.queryParamMap.get('name')?.trim() ?? '';
    this.pageTitle = this.noteName || TYPE_TITLES[this.noteType];

    const id = this.route.snapshot.paramMap.get('id');
    if (id !== null) {
      this.noteId = Number(id);
      if (!Number.isSafeInteger(this.noteId) || this.noteId < 1) {
        await this.showError('The requested note ID is invalid.');
        await this.router.navigateByUrl('/');
        return;
      }

      try {
        const note = await this.sqlite.read(this.noteId);
        if (!note) {
          await this.showError('The requested note could not be found.');
          await this.router.navigateByUrl('/');
          return;
        }
        this.loadNote(note);
      } catch (error) {
        console.error('Unable to load note:', error);
        await this.showError('Unable to load this note from the database.');
        await this.router.navigateByUrl('/');
        return;
      }
    } else {
      try {
        this.noteId = await this.sqlite.create({
          title: this.noteName,
          type: this.noteType,
          content: '',
          items: [],
        });
      } catch (error) {
        console.error('Unable to create note:', error);
        await this.showError('Unable to create this note.');
        await this.router.navigateByUrl('/');
        return;
      }
    }

    this.isInitializing = false;
    this.updateRowStates();
  }

  ionViewWillLeave(): void {
    void this.flushPendingSave();
  }

  ngOnDestroy(): void {
    void this.flushPendingSave();
  }

  onNoteChange(): void {
    this.updateRowStates();
    this.scheduleAutoSave();
  }

  addListItem(): void {
    if (this.canAddRow(this.listItems)) {
      this.listItems.push({ ...EMPTY_LIST_ITEM });
      this.updateRowStates();
      this.scheduleAutoSave();
    }
  }

  removeListItem(row: ListItemRow): void {
    this.listItems = this.listItems.filter((item) => item !== row);
    this.updateRowStates();
    this.scheduleAutoSave();
  }

  addChecklistItem(): void {
    if (this.canAddRow(this.checklistItems)) {
      this.checklistItems.push({ ...EMPTY_CHECKLIST_ITEM });
      this.updateRowStates();
      this.scheduleAutoSave();
    }
  }

  removeChecklistItem(row: ChecklistItemRow): void {
    this.checklistItems = this.checklistItems.filter((item) => item !== row);
    this.updateRowStates();
    this.scheduleAutoSave();
  }

  toggleChecklistItem(row: ChecklistItemRow): void {
    row.checked = !row.checked;
    this.scheduleAutoSave();
  }

  async goBack(): Promise<void> {
    await this.flushPendingSave();
    await this.router.navigateByUrl('/');
  }

  async openDeletePopup(): Promise<void> {
    await this.deleteModal?.present();
  }

  async cancelDelete(): Promise<void> {
    await this.deleteModal?.dismiss();
  }

  async confirmDelete(): Promise<void> {
    if (this.noteId === undefined) {
      return;
    }

    this.isDeleting = true;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
    }

    try {
      await this.saveQueue;
      await this.sqlite.delete(this.noteId);
      await this.deleteModal?.dismiss();
      await this.router.navigateByUrl('/');
    } catch (error) {
      console.error('Unable to delete note:', error);
      await this.showError('Unable to delete this note.');
    } finally {
      this.isDeleting = false;
    }
  }

  private loadNote(note: Note): void {
    this.noteName = note.title;
    this.noteType = note.type;
    this.pageTitle = note.title || TYPE_TITLES[note.type];
    this.noteText = note.content ?? '';

    if (note.type === 'list') {
      this.listItems = note.items?.length
        ? note.items.map((item) => this.toListRow(item))
        : [{ ...EMPTY_LIST_ITEM }];
    } else if (note.type === 'checklist') {
      this.checklistItems = note.items?.length
        ? note.items.map((item) => ({
            ...this.toListRow(item),
            checked: item.checked ?? false,
          }))
        : [{ ...EMPTY_CHECKLIST_ITEM }];
    }
  }

  private getNoteItems(): NoteItem[] {
    if (this.noteType === 'text') {
      return [];
    }

    const rows =
      this.noteType === 'list' ? this.listItems : this.checklistItems;

    return rows
      .filter((row) => row.item.trim() || row.description.trim())
      .map((row, position) => ({
        text: row.item.trim(),
        description: row.description.trim(),
        checked: 'checked' in row && row.checked === true,
        position,
      }));
  }

  private toListRow(item: NoteItem): ListItemRow {
    return {
      item: item.text,
      description: item.description ?? '',
    };
  }

  private canAddRow(rows: readonly ListItemRow[]): boolean {
    const lastRow = rows.at(-1);
    return (
      lastRow === undefined ||
      Boolean(lastRow.item.trim() || lastRow.description.trim())
    );
  }

  private updateRowStates(): void {
    this.hasListItems = this.listItems.length > 0;
    this.hasChecklistItems = this.checklistItems.length > 0;
    this.isAddListDisabled = !this.canAddRow(this.listItems);
    this.isAddChecklistDisabled = !this.canAddRow(this.checklistItems);
  }

  private scheduleAutoSave(): void {
    if (this.isInitializing || this.isDeleting) {
      return;
    }

    // Coalesce rapid keystrokes, then serialize writes so older drafts cannot overwrite newer ones.
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      this.enqueueSave();
    }, 300);
  }

  flushPendingSave(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
      this.enqueueSave();
    }
    return this.saveQueue;
  }

  private enqueueSave(): void {
    const note: Note = {
      title: this.noteName,
      type: this.noteType,
      content: this.noteType === 'text' ? this.noteText : '',
      items: this.getNoteItems(),
    };
    const noteId = this.noteId;

    if (noteId === undefined || this.isDeleting) {
      return;
    }

    this.saveQueue = this.saveQueue
      .then(() => this.sqlite.update(noteId, note))
      .catch(async (error: unknown) => {
        console.error('Unable to autosave note:', error);
        await this.showError('Unable to save your latest changes.');
      });
  }

  private async showError(message: string): Promise<void> {
    const alert = await this.alertController.create({
      header: 'Note error',
      message,
      buttons: ['OK'],
    });
    await alert.present();
  }
}
