import { ChangeDetectorRef, Component, HostListener, ViewChild, inject, type ElementRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  AlertController,
  IonContent,
  IonFab,
  IonIcon,
  IonModal,
  LoadingController,
  ToastController,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  add,
  arrowBack,
  checkboxOutline,
  chevronDown,
  close,
  documentTextOutline,
  download,
  listOutline,
  search,
  searchOutline,
  star,
  starOutline,
} from 'ionicons/icons';

import type { Note, NoteType } from '../services/sqlite';
import { SQLiteService } from '../services/sqlite';

export interface NoteTypeOption {
  name: string;
  type: NoteType;
}

type NotesTab = 'all' | 'bookmarks' | NoteType;
type PdfCategory = 'ALL' | 'TEXT' | 'LISTS' | 'CHECKLISTS';
type NotePdfCategory = Exclude<PdfCategory, 'ALL'>;

const PDF_CATEGORY_TYPES: Record<NotePdfCategory, NoteType> = {
  TEXT: 'text',
  LISTS: 'list',
  CHECKLISTS: 'checklist',
};
const NOTE_TYPE_LABELS: Record<NoteType, string> = {
  text: 'Text',
  list: 'List',
  checklist: 'Checklist',
};
const TIME_FORMATTER = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const DATE_FORMATTER = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

@Component({
  selector: 'app-home',
  templateUrl: 'home.page.html',
  styleUrls: ['home.page.scss'],
  imports: [FormsModule, IonContent, IonFab, IonIcon, IonModal],
})
export class HomePage {
  @ViewChild('createModal') createModal?: IonModal;
  @ViewChild('downloadModal') downloadModal?: IonModal;
  @ViewChild('pdfResultModal') pdfResultModal?: IonModal;
  @ViewChild('notesTabs') private notesTabs?: ElementRef<HTMLElement>;

  private readonly router = inject(Router);
  private readonly sqlite = inject(SQLiteService);
  private readonly alertController = inject(AlertController);
  private readonly loadingController = inject(LoadingController);
  private readonly toastController = inject(ToastController);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private noteLoadVersion = 0;
  private readonly pendingBookmarkUpdates = new Set<number>();
  private visibleNotesCache: Note[] = [];
  private cachedNotes?: Note[];
  private cachedTab?: NotesTab;
  private cachedQuery?: string;

  notes: Note[] = [];
  activeTab: NotesTab = 'all';
  searchText = '';
  appliedSearchText = '';
  isSearchOpen = false;
  noteName = '';
  selectedType: NoteType = 'text';
  selectedTypeLabel = 'Text';
  isNameError = false;
  isTypeDropdownOpen = false;
  isCreatingNote = false;
  pdfName = '';
  pdfCategory: PdfCategory = 'ALL';
  isPdfCategoryDropdownOpen = false;
  isPdfNameError = false;
  isPdfExporting = false;
  deleteAfterDownload = false;
  pdfResultTitle = 'Download complete';
  pdfResultMessage = '';

  readonly options: readonly NoteTypeOption[] = [
    { name: 'Text', type: 'text' },
    { name: 'List', type: 'list' },
    { name: 'Checklist', type: 'checklist' },
  ];

  readonly pdfCategoryOptions: readonly PdfCategory[] = ['ALL', 'TEXT', 'LISTS', 'CHECKLISTS'];

  readonly categories = [
    { title: 'Text', type: 'text', icon: 'document-text-outline', color: 'text' },
    { title: 'Lists', type: 'list', icon: 'list-outline', color: 'list' },
    { title: 'Checklists', type: 'checklist', icon: 'checkbox-outline', color: 'checklist' },
  ] as const;

  readonly tabs: readonly { label: string; value: NotesTab }[] = [
    { label: 'ALL', value: 'all' },
    { label: 'BOOKMARKS', value: 'bookmarks' },
    { label: 'TEXT', value: 'text' },
    { label: 'LISTS', value: 'list' },
    { label: 'CHECKLISTS', value: 'checklist' },
  ];

  constructor() {
    addIcons({
      add,
      arrowBack,
      checkboxOutline,
      chevronDown,
      close,
      documentTextOutline,
      download,
      listOutline,
      search,
      searchOutline,
      star,
      starOutline,
    });
  }

  ionViewWillEnter(): void {
    void this.loadNotes();
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    this.scrollActiveTabIntoView('auto');
  }

  get visibleNotes(): Note[] {
    const query = this.appliedSearchText.toLowerCase();
    if (this.cachedNotes !== this.notes || this.cachedTab !== this.activeTab || this.cachedQuery !== query) {
      const notes =
        this.activeTab === 'bookmarks'
          ? this.notes.filter((note) => note.bookmarked)
          : this.activeTab === 'all'
            ? this.notes
            : this.notes.filter((note) => note.type === this.activeTab);

      this.visibleNotesCache = this.sortNotesByCreationDate(notes).filter(
        (note) => !query || this.getSearchableText(note).includes(query),
      );
      this.cachedNotes = this.notes;
      this.cachedTab = this.activeTab;
      this.cachedQuery = query;
    }
    return this.visibleNotesCache;
  }

  async openCreatePopup(): Promise<void> {
    this.noteName = '';
    this.selectedType = 'text';
    this.selectedTypeLabel = 'Text';
    this.isNameError = false;
    this.isTypeDropdownOpen = false;
    await this.createModal?.present();
  }

  async closeCreatePopup(): Promise<void> {
    this.isNameError = false;
    this.isTypeDropdownOpen = false;
    await this.createModal?.dismiss();
  }

  async openDownloadPopup(): Promise<void> {
    this.pdfName = '';
    this.pdfCategory = 'ALL';
    this.isPdfCategoryDropdownOpen = false;
    this.isPdfNameError = false;
    this.deleteAfterDownload = false;
    await this.downloadModal?.present();
  }

  async closeDownloadPopup(): Promise<void> {
    this.isPdfCategoryDropdownOpen = false;
    await this.downloadModal?.dismiss();
  }

  async closePdfResult(): Promise<void> {
    await this.pdfResultModal?.dismiss();
  }

  async confirmDownload(): Promise<void> {
    const pdfName = this.pdfName.trim();
    if (!pdfName) {
      this.isPdfNameError = true;
      return;
    }
    if (this.isPdfExporting) {
      return;
    }

    const category = this.pdfCategory;
    const shouldDeleteAfterDownload = this.deleteAfterDownload;
    this.isPdfExporting = true;
    this.isPdfCategoryDropdownOpen = false;
    const loadingStartedAt = Date.now();
    let loading: HTMLIonLoadingElement | undefined;
    let outcome: 'success' | 'download-error' | 'delete-error' | 'empty' = 'empty';
    try {
      loading = await this.loadingController.create({
        message: 'Preparing PDF...',
        spinner: 'crescent',
        backdropDismiss: false,
      });
      await loading.present();

      const notes = await this.sqlite.read();
      this.notes = notes;
      this.changeDetector.markForCheck();
      const notesToExport = this.sortNotesByCreationDate(notes).filter((note) =>
        this.matchesPdfCategory(note, category),
      );
      if (notesToExport.length) {
        const { downloadNotesPdf } = await import('../services/notes-pdf');
        await downloadNotesPdf(notesToExport, pdfName);
        outcome = 'success';

        if (shouldDeleteAfterDownload) {
          try {
            const noteIds: number[] = [];
            for (const note of notesToExport) {
              if (note.id === undefined) {
                throw new Error('A selected note is missing its database ID.');
              }
              noteIds.push(note.id);
            }
            await this.sqlite.deleteMany(noteIds);
            this.notes = this.notes.filter((note) => !noteIds.includes(note.id ?? -1));
          } catch (error) {
            console.error('PDF downloaded, but selected notes could not be deleted:', error);
            outcome = 'delete-error';
          }
        }

        await this.downloadModal?.dismiss();
      }
    } catch (error) {
      console.error('Unable to create or download the PDF:', error);
      if (outcome === 'empty') {
        outcome = 'download-error';
      }
    } finally {
      await new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, 1000 - (Date.now() - loadingStartedAt))));
      if (loading) {
        await loading.dismiss();
      }
      this.isPdfExporting = false;
      this.changeDetector.markForCheck();
    }

    if (outcome === 'empty') {
      const toast = await this.toastController.create({
        message: 'No notes to download.',
        duration: 2000,
        position: 'bottom',
      });
      await toast.present();
    } else if (outcome === 'success') {
      await this.showPdfExportResult('PDF downloaded successfully.', true);
    } else if (outcome === 'delete-error') {
      await this.showPdfExportResult('PDF downloaded successfully, but the selected notes could not be deleted.', true);
    } else {
      await this.showPdfExportResult("Couldn't download the PDF. Please try again.", false);
    }
  }

  onPdfNameChange(): void {
    if (this.pdfName.trim()) {
      this.isPdfNameError = false;
    }
  }

  togglePdfCategoryDropdown(): void {
    this.isPdfCategoryDropdownOpen = !this.isPdfCategoryDropdownOpen;
  }

  selectPdfCategory(category: PdfCategory): void {
    this.pdfCategory = category;
    this.isPdfCategoryDropdownOpen = false;
  }

  toggleTypeDropdown(): void {
    this.isTypeDropdownOpen = !this.isTypeDropdownOpen;
  }

  selectType(option: NoteTypeOption): void {
    this.selectedType = option.type;
    this.selectedTypeLabel = option.name;
    this.isTypeDropdownOpen = false;
  }

  onNameChange(): void {
    if (this.noteName.trim()) {
      this.isNameError = false;
    }
  }

  async confirmCreate(): Promise<void> {
    if (this.isCreatingNote) {
      return;
    }

    const trimmedName = this.noteName.trim();
    if (!trimmedName) {
      this.isNameError = true;
      return;
    }

    this.isCreatingNote = true;
    this.isNameError = false;
    this.isSearchOpen = false;
    this.resetSearch();
    this.isTypeDropdownOpen = false;
    try {
      await this.createModal?.dismiss();
      await this.router.navigate(['/add-edit-item', this.selectedType], {
        queryParams: { name: trimmedName, draftId: Date.now().toString() },
      });
    } catch (error) {
      console.error('Unable to open the new note:', error);
      await this.showError('Unable to open a new note.');
    } finally {
      this.isCreatingNote = false;
      this.changeDetector.markForCheck();
    }
  }

  private async loadNotes(): Promise<void> {
    const version = ++this.noteLoadVersion;
    try {
      const notes = await this.sqlite.read();
      if (version === this.noteLoadVersion) {
        this.notes = notes;
        this.changeDetector.markForCheck();
      }
    } catch (error) {
      console.error('Unable to load notes for Home:', error);
      await this.showError('Unable to load saved notes.');
    }
  }

  async editNote(note: Note): Promise<void> {
    if (note.id === undefined) {
      return;
    }
    await this.router.navigate(['/add-edit-item', note.type, note.id], {
      queryParams: { name: note.title },
    });
  }

  async toggleBookmark(noteId: number | undefined): Promise<void> {
    if (noteId === undefined || !Number.isSafeInteger(noteId) || noteId < 1) {
      console.error('Cannot update bookmark without a valid note ID:', noteId);
      await this.showError('Unable to identify this item. Please refresh and try again.');
      return;
    }

    const note = this.notes.find((savedNote) => savedNote.id === noteId);
    if (!note) {
      console.error(`Note with ID ${noteId} is not present in the Home list.`);
      await this.showError('This item is no longer available. Please refresh and try again.');
      return;
    }
    if (this.pendingBookmarkUpdates.has(noteId)) {
      return;
    }

    this.pendingBookmarkUpdates.add(noteId);
    const bookmarked = !note.bookmarked;
    try {
      await this.sqlite.setBookmark(noteId, bookmarked);
      this.notes = this.notes.map((savedNote) => (savedNote.id === noteId ? { ...savedNote, bookmarked } : savedNote));
      this.changeDetector.markForCheck();
    } catch (error) {
      console.error('Unable to update note bookmark:', error);
      await this.showError('Unable to update this bookmark.');
    } finally {
      this.pendingBookmarkUpdates.delete(noteId);
    }
  }

  getPreview(note: Note): string {
    if (note.type === 'text') {
      return note.content?.trim() ?? '';
    }
    if (note.type === 'checklist') {
      return '';
    }
    return (
      note.items
        ?.map((item) => item.text.trim())
        .filter(Boolean)
        .join(' · ') ?? ''
    );
  }

  private getSearchableText(note: Note): string {
    return [
      note.title,
      note.content ?? '',
      ...(note.items ?? []).flatMap((item) => [item.text, item.description ?? '']),
    ]
      .join(' ')
      .toLowerCase();
  }

  private matchesPdfCategory(note: Note, category: PdfCategory): boolean {
    return category === 'ALL' || note.type === PDF_CATEGORY_TYPES[category];
  }

  private sortNotesByCreationDate(notes: readonly Note[]): Note[] {
    const creationTime = (note: Note): number => {
      const timestamp = Date.parse(note.createdAt ?? '');
      return Number.isFinite(timestamp) ? timestamp : (note.id ?? 0);
    };

    return [...notes].sort((a, b) => creationTime(b) - creationTime(a) || (b.id ?? 0) - (a.id ?? 0));
  }

  getCategoryCount(type: NoteType): string {
    return String(this.notes.filter((note) => note.type === type).length).padStart(2, '0');
  }

  getTypeLabel(type: NoteType): string {
    return NOTE_TYPE_LABELS[type];
  }

  getChecklistProgressLabel(note: Note): string {
    let total = 0;
    let completed = 0;
    for (const item of note.items ?? []) {
      if (item.text.trim()) {
        total++;
        if (item.checked) {
          completed++;
        }
      }
    }
    return `${completed} of ${total} completed`;
  }

  formatCreatedAt(value?: string): string {
    if (!value) {
      return '';
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return '';
    }

    const time = TIME_FORMATTER.format(date);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);

    if (date.toDateString() === today.toDateString()) {
      return `Today, ${time}`;
    }
    if (date.toDateString() === yesterday.toDateString()) {
      return 'Yesterday';
    }
    return DATE_FORMATTER.format(date);
  }

  selectTab(tab: NotesTab): void {
    this.activeTab = tab;
    this.scrollActiveTabIntoView('smooth');
  }

  toggleSearch(): void {
    this.isSearchOpen = !this.isSearchOpen;
    this.resetSearch();
  }

  submitSearch(event: Event): void {
    event.preventDefault();
    this.appliedSearchText = this.searchText.trim();
    this.activeTab = 'all';
    this.scrollActiveTabIntoView('smooth');
  }

  private resetSearch(): void {
    this.searchText = '';
    this.appliedSearchText = '';
    this.activeTab = 'all';
    this.scrollActiveTabIntoView('smooth');
  }

  private scrollActiveTabIntoView(behavior: ScrollBehavior): void {
    requestAnimationFrame(() => {
      const container = this.notesTabs?.nativeElement;
      const activeTab = container?.querySelector<HTMLButtonElement>('.active');
      if (!container || !activeTab) {
        return;
      }

      const containerBounds = container.getBoundingClientRect();
      const tabBounds = activeTab.getBoundingClientRect();
      let scrollLeft = container.scrollLeft;

      if (tabBounds.left < containerBounds.left) {
        scrollLeft -= containerBounds.left - tabBounds.left;
      } else if (tabBounds.right > containerBounds.right) {
        scrollLeft += tabBounds.right - containerBounds.right;
      } else {
        return;
      }

      container.scrollTo({ left: scrollLeft, behavior });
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

  private async showPdfExportResult(message: string, succeeded: boolean): Promise<void> {
    this.pdfResultTitle = succeeded ? 'Download complete' : 'Download failed';
    this.pdfResultMessage = message;
    await this.pdfResultModal?.present();
  }
}
