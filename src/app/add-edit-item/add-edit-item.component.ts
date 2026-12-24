import { ChangeDetectorRef, Component, ViewChild, inject } from '@angular/core';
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
  IonProgressBar,
  IonTitle,
  IonToolbar,
  LoadingController,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  add,
  arrowBack,
  checkmarkCircle,
  documentTextOutline,
  download,
  ellipseOutline,
  trashOutline,
} from 'ionicons/icons';

import type { Note, NoteItem, NoteType } from '../services/sqlite';
import { SQLiteService } from '../services/sqlite';

export interface ListItemRow {
  item: string;
}

export interface ChecklistItemRow extends ListItemRow {
  checked: boolean;
}

type DeleteAction =
  | { type: 'note' }
  | { type: 'list-item'; row: ListItemRow }
  | { type: 'checklist-item'; row: ChecklistItemRow }
  | { type: 'completed-items' };

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

const EMPTY_LIST_ITEM: ListItemRow = { item: '' };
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
    IonProgressBar,
    IonTitle,
    IonToolbar,
  ],
})
export class AddEditItemComponent implements OnInit, OnDestroy {
  @ViewChild('deleteModal') deleteModal?: IonModal;
  @ViewChild('pdfResultModal') pdfResultModal?: IonModal;

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly sqlite = inject(SQLiteService);
  private readonly alertController = inject(AlertController);
  private readonly loadingController = inject(LoadingController);
  private readonly changeDetector = inject(ChangeDetectorRef);

  noteId?: number;
  noteType: NoteType = 'text';
  noteName = '';
  pageTitle = 'Add Note';
  noteText = '';
  listItems: ListItemRow[] = [{ ...EMPTY_LIST_ITEM }];
  checklistItems: ChecklistItemRow[] = [{ ...EMPTY_CHECKLIST_ITEM }];
  isAddListDisabled = true;
  isAddChecklistDisabled = true;
  isPdfExporting = false;
  pdfResultTitle = 'Download complete';
  pdfResultMessage = '';
  saveStatus: SaveStatus = 'idle';
  private isInitializing = true;
  private isDeleting = false;
  private saveVersion = 0;
  private pendingDeleteAction?: DeleteAction;
  private activeRouteKey?: string;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private saveQueue: Promise<void> = Promise.resolve();
  private pendingNoteCreation?: Promise<number>;

  constructor() {
    addIcons({
      add,
      arrowBack,
      checkmarkCircle,
      documentTextOutline,
      download,
      ellipseOutline,
      trashOutline,
    });
  }

  async ngOnInit(): Promise<void> {
    await this.initializeRoute();
  }

  ionViewWillEnter(): void {
    void this.initializeRoute();
  }

  private async initializeRoute(): Promise<void> {
    const routeKey = JSON.stringify([
      this.route.snapshot.paramMap.get('type'),
      this.route.snapshot.paramMap.get('id'),
      this.route.snapshot.queryParamMap.get('name'),
      this.route.snapshot.queryParamMap.get('draftId'),
    ]);
    if (routeKey === this.activeRouteKey) {
      return;
    }

    this.activeRouteKey = routeKey;
    if (this.noteId !== undefined || this.pendingNoteCreation) {
      await this.flushPendingSave();
    }
    this.isInitializing = true;
    this.isDeleting = false;
    this.noteId = undefined;

    const type = this.route.snapshot.paramMap.get('type');
    this.noteType = type === 'list' || type === 'checklist' ? type : 'text';
    this.noteName = this.route.snapshot.queryParamMap.get('name')?.trim() ?? '';
    this.noteText = '';
    this.listItems = [{ ...EMPTY_LIST_ITEM }];
    this.checklistItems = [{ ...EMPTY_CHECKLIST_ITEM }];
    this.saveStatus = 'idle';

    const id = this.route.snapshot.paramMap.get('id');
    this.pageTitle = id === null ? 'Add Note' : 'Edit Note';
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
      const creation = this.sqlite.create({
        title: this.noteName,
        type: this.noteType,
        content: '',
        items: [],
      });
      this.pendingNoteCreation = creation;
      try {
        this.noteId = await creation;
      } catch (error) {
        console.error('Unable to create note:', error);
        await this.showError('Unable to create this note.');
        await this.router.navigateByUrl('/');
        return;
      } finally {
        if (this.pendingNoteCreation === creation) {
          this.pendingNoteCreation = undefined;
        }
      }
    }

    this.isInitializing = false;
    this.saveStatus = 'saved';
    this.updateRowStates();
    this.changeDetector.markForCheck();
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

  async requestDeleteListItem(row: ListItemRow): Promise<void> {
    await this.openDeleteConfirmation({ type: 'list-item', row });
  }

  addChecklistItem(): void {
    if (this.canAddRow(this.checklistItems)) {
      this.checklistItems.push({ ...EMPTY_CHECKLIST_ITEM });
      this.updateRowStates();
      this.scheduleAutoSave();
    }
  }

  async requestDeleteChecklistItem(row: ChecklistItemRow): Promise<void> {
    await this.openDeleteConfirmation({ type: 'checklist-item', row });
  }

  toggleChecklistItem(row: ChecklistItemRow): void {
    row.checked = !row.checked;
    this.scheduleAutoSave();
  }

  async requestClearCompleted(): Promise<void> {
    await this.openDeleteConfirmation({ type: 'completed-items' });
  }

  resizeItemTextarea(event: Event): void {
    const textarea = event.target;
    if (!(textarea instanceof HTMLTextAreaElement)) {
      return;
    }

    textarea.style.height = 'auto';
    textarea.style.height = `${textarea.scrollHeight}px`;
  }

  get listItemCount(): number {
    return this.listItems.filter((row) => row.item.trim()).length;
  }

  get listProgress(): number {
    return this.listItems.length ? this.listItemCount / this.listItems.length : 0;
  }

  get checklistTotal(): number {
    return this.checklistItems.filter((row) => row.item.trim()).length;
  }

  get completedChecklistCount(): number {
    return this.checklistItems.filter((row) => row.item.trim() && row.checked).length;
  }

  get checklistProgress(): number {
    return this.checklistTotal ? this.completedChecklistCount / this.checklistTotal : 0;
  }

  get saveStatusLabel(): string {
    if (this.saveStatus === 'saving') {
      return 'Saving...';
    }
    if (this.saveStatus === 'saved') {
      return 'Saved';
    }
    return this.saveStatus === 'error' ? 'Save failed' : '';
  }

  async downloadCurrentNotePdf(): Promise<void> {
    const noteId = this.noteId;
    if (noteId === undefined || this.isPdfExporting || this.isInitializing || this.isDeleting) {
      return;
    }

    this.isPdfExporting = true;
    this.changeDetector.markForCheck();

    const loadingStartedAt = Date.now();
    let loading: HTMLIonLoadingElement | undefined;
    let succeeded = false;
    try {
      loading = await this.loadingController.create({
        message: 'Preparing PDF...',
        spinner: 'crescent',
        backdropDismiss: false,
      });
      await loading.present();

      const draft = {
        title: this.noteName,
        type: this.noteType,
        content: this.noteType === 'text' ? this.noteText : '',
        items: this.getNoteItems(),
      };
      const storedNote = await this.sqlite.read(noteId);
      if (!storedNote) {
        throw new Error(`Note with ID ${noteId} was not found.`);
      }

      const note: Note = { ...storedNote, ...draft };
      const { downloadNotesPdf } = await import('../services/notes-pdf');
      await downloadNotesPdf([note], note.title.trim() || 'Untitled');
      succeeded = true;
    } catch (error) {
      console.error('Unable to download note as PDF:', error);
    } finally {
      await new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, 1000 - (Date.now() - loadingStartedAt))));
      if (loading) {
        await loading.dismiss();
      }
      this.isPdfExporting = false;
      this.changeDetector.markForCheck();
    }

    await this.showPdfDownloadResult(succeeded);
  }

  async goBack(): Promise<void> {
    await this.flushPendingSave();
    await this.router.navigateByUrl('/');
  }

  async closePdfResult(): Promise<void> {
    await this.pdfResultModal?.dismiss();
  }

  async openDeletePopup(): Promise<void> {
    await this.openDeleteConfirmation({ type: 'note' });
  }

  async cancelDelete(): Promise<void> {
    this.pendingDeleteAction = undefined;
    await this.deleteModal?.dismiss();
  }

  async confirmDelete(): Promise<void> {
    const action = this.pendingDeleteAction;
    if (!action) {
      return;
    }

    if (action.type === 'note') {
      await this.deleteNote();
      return;
    }

    if (action.type === 'list-item') {
      this.listItems = this.listItems.filter((item) => item !== action.row);
    } else if (action.type === 'checklist-item') {
      this.checklistItems = this.checklistItems.filter((item) => item !== action.row);
    } else {
      this.checklistItems = this.checklistItems.filter((row) => !row.checked);
    }

    this.pendingDeleteAction = undefined;
    this.updateRowStates();
    this.scheduleAutoSave();
    await this.deleteModal?.dismiss();
  }

  private async openDeleteConfirmation(action: DeleteAction): Promise<void> {
    this.pendingDeleteAction = action;
    await this.deleteModal?.present();
  }

  private async deleteNote(): Promise<void> {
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
      this.pendingDeleteAction = undefined;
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
    this.noteText = note.content ?? '';

    if (note.type === 'list') {
      this.listItems = note.items?.length ? note.items.map((item) => this.toListRow(item)) : [{ ...EMPTY_LIST_ITEM }];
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

    const rows = this.noteType === 'list' ? this.listItems : this.checklistItems;

    return rows
      .filter((row) => row.item.trim())
      .map((row, position) => ({
        text: row.item.trim(),
        checked: 'checked' in row && row.checked === true,
        position,
      }));
  }

  private toListRow(item: NoteItem): ListItemRow {
    return {
      item: item.text,
    };
  }

  private canAddRow(rows: readonly ListItemRow[]): boolean {
    const lastRow = rows.at(-1);
    return lastRow === undefined || Boolean(lastRow.item.trim());
  }

  private updateRowStates(): void {
    this.isAddListDisabled = !this.canAddRow(this.listItems);
    this.isAddChecklistDisabled = !this.canAddRow(this.checklistItems);
  }

  private scheduleAutoSave(): void {
    if (this.isInitializing || this.isDeleting) {
      return;
    }

    this.saveStatus = 'saving';
    this.changeDetector.markForCheck();
    const version = ++this.saveVersion;
    // Coalesce rapid keystrokes, then serialize writes so older drafts cannot overwrite newer ones.
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      this.enqueueSave(version);
    }, 300);
  }

  async flushPendingSave(): Promise<void> {
    const pendingCreation = this.pendingNoteCreation;
    if (pendingCreation) {
      try {
        await pendingCreation;
      } catch {
        // initializeRoute reports note creation failures.
      }
    }

    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
      this.enqueueSave(this.saveVersion);
    }
    await this.saveQueue;
  }

  private enqueueSave(version: number): void {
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
      .then(() => {
        if (version === this.saveVersion) {
          this.saveStatus = 'saved';
          this.changeDetector.markForCheck();
        }
      })
      .catch(async (error: unknown) => {
        if (version === this.saveVersion) {
          this.saveStatus = 'error';
          this.changeDetector.markForCheck();
        }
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

  private async showPdfDownloadResult(succeeded: boolean): Promise<void> {
    this.pdfResultTitle = succeeded ? 'Download complete' : 'Download failed';
    this.pdfResultMessage = succeeded ? 'PDF downloaded successfully.' : "Couldn't download the PDF. Please try again.";
    await this.pdfResultModal?.present();
  }
}
