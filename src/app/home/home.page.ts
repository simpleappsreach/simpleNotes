import {
  ChangeDetectorRef,
  Component,
  HostListener,
  ViewChild,
  inject,
  type ElementRef,
  type OnDestroy,
  type OnInit,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NavigationEnd, Router } from '@angular/router';
import { AlertController, IonContent, IonFab, IonIcon, IonModal } from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  add,
  arrowBack,
  checkboxOutline,
  chevronDown,
  close,
  documentTextOutline,
  listOutline,
  searchOutline,
  star,
  starOutline,
} from 'ionicons/icons';
import { filter } from 'rxjs';
import type { Subscription } from 'rxjs';

import type { Note, NoteType } from '../services/sqlite';
import { SQLiteService } from '../services/sqlite';

export interface NoteTypeOption {
  name: string;
  type: NoteType;
}

type NotesTab = 'all' | 'bookmarks' | NoteType;

@Component({
  selector: 'app-home',
  templateUrl: 'home.page.html',
  styleUrls: ['home.page.scss'],
  imports: [FormsModule, IonContent, IonFab, IonIcon, IonModal],
})
export class HomePage implements OnInit, OnDestroy {
  @ViewChild('createModal') createModal?: IonModal;
  @ViewChild('notesTabs') private notesTabs?: ElementRef<HTMLElement>;

  private readonly router = inject(Router);
  private readonly sqlite = inject(SQLiteService);
  private readonly alertController = inject(AlertController);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private navigationSubscription?: Subscription;
  private noteLoadVersion = 0;
  private readonly pendingBookmarkUpdates = new Set<number>();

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

  readonly options: readonly NoteTypeOption[] = [
    { name: 'Text', type: 'text' },
    { name: 'List', type: 'list' },
    { name: 'Checklist', type: 'checklist' },
  ];

  readonly categories = [
    { title: 'Text', type: 'text', icon: 'document-text-outline', color: 'text' },
    { title: 'Lists', type: 'list', icon: 'list-outline', color: 'list' },
    { title: 'Checklists', type: 'checklist', icon: 'checkbox-outline', color: 'checklist' },
  ] as const;

  readonly tabs: readonly { label: string; value: NotesTab }[] = [
    { label: 'ALL', value: 'all' },
    { label: 'BOOKMARKS', value: 'bookmarks' },
    { label: 'TEXT', value: 'text' },
    { label: 'LIST', value: 'list' },
    { label: 'CHECKLIST', value: 'checklist' },
  ];

  constructor() {
    addIcons({
      add,
      arrowBack,
      checkboxOutline,
      chevronDown,
      close,
      documentTextOutline,
      listOutline,
      searchOutline,
      star,
      starOutline,
    });
  }

  ngOnInit(): void {
    // Reload notes after returning from the editor, including autosaved changes.
    this.navigationSubscription = this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .subscribe((event) => {
        if (event.urlAfterRedirects.split('?')[0] === '/') {
          void this.loadNotes();
        }
      });
    void this.loadNotes();
  }

  ionViewWillEnter(): void {
    void this.loadNotes();
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    this.scrollActiveTabIntoView('auto');
  }

  ngOnDestroy(): void {
    this.navigationSubscription?.unsubscribe();
  }

  get visibleNotes(): Note[] {
    const notes =
      this.activeTab === 'bookmarks'
        ? this.notes.filter((note) => note.bookmarked)
        : this.activeTab === 'all'
          ? this.notes
          : this.notes.filter((note) => note.type === this.activeTab);
    const query = this.appliedSearchText.toLowerCase();

    return [...notes]
      .sort((a, b) => Date.parse(b.createdAt ?? '') - Date.parse(a.createdAt ?? ''))
      .filter((note) => !query || this.getSearchableText(note).includes(query));
  }

  async openCreatePopup(): Promise<void> {
    try {
      // Fetch and print the latest database state before showing the create popup.
      this.notes = await this.sqlite.read();
      this.changeDetector.markForCheck();
      console.log('Current notes:', this.notes);
    } catch (error) {
      console.error('Unable to read notes before creating a new note:', error);
      await this.showError('Unable to load current notes.');
      return;
    }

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
    const trimmedName = this.noteName.trim();
    if (!trimmedName) {
      this.isNameError = true;
      return;
    }

    this.isNameError = false;
    this.isSearchOpen = false;
    this.resetSearch();
    this.isTypeDropdownOpen = false;
    await this.createModal?.dismiss();
    await this.router.navigate(['/add-edit-item', this.selectedType], {
      queryParams: { name: trimmedName, draftId: Date.now().toString() },
    });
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

  getCategoryCount(type: NoteType): string {
    return String(this.notes.filter((note) => note.type === type).length).padStart(2, '0');
  }

  getTypeLabel(type: NoteType): string {
    return type === 'checklist' ? 'Checklist' : type === 'list' ? 'List' : 'Text';
  }

  getChecklistProgressLabel(note: Note): string {
    const items = (note.items ?? []).filter((item) => item.text.trim());
    const completed = items.filter((item) => item.checked).length;
    return `${completed} of ${items.length} completed`;
  }

  formatCreatedAt(value?: string): string {
    if (!value) {
      return '';
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return '';
    }

    const time = new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);

    if (date.toDateString() === today.toDateString()) {
      return `Today, ${time}`;
    }
    if (date.toDateString() === yesterday.toDateString()) {
      return 'Yesterday';
    }
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
    }).format(date);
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
}
