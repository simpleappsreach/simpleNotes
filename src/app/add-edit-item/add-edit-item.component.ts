import { Component, Input } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonIcon, IonTitle, IonToolbar } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { add, trashOutline } from 'ionicons/icons';

import type { NoteType } from '../services/sqlite';

export interface ListItemRow {
  item: string;
  description: string;
}

export interface ChecklistItemRow {
  item: string;
  description: string;
  checked: boolean;
}

const TYPE_TITLES: Record<NoteType, string> = {
  text: 'Add Text Note',
  list: 'Add List Note',
  checklist: 'Add Checklist Note',
};

@Component({
  selector: 'app-add-edit-item',
  templateUrl: './add-edit-item.component.html',
  styleUrls: ['./add-edit-item.component.scss'],
  imports: [FormsModule, IonBackButton, IonButtons, IonContent, IonHeader, IonIcon, IonTitle, IonToolbar],
})
export class AddEditItemComponent {
  noteType: NoteType = 'text';
  noteName = '';
  pageTitle = TYPE_TITLES.text;
  noteText = '';
  listItems: ListItemRow[] = [{ item: '', description: '' }];
  checklistItems: ChecklistItemRow[] = [{ item: '', description: '', checked: false }];
  hasListItems = true;
  hasChecklistItems = true;
  isAddListDisabled = true;
  isAddChecklistDisabled = true;

  constructor() {
    addIcons({ add, trashOutline });
  }

  @Input()
  set name(value: string | undefined) {
    const trimmed = value?.trim() ?? '';
    this.noteName = trimmed;
    this.pageTitle = trimmed || TYPE_TITLES[this.noteType];
  }

  @Input()
  set type(value: string | undefined) {
    this.noteType = value === 'list' || value === 'checklist' ? value : 'text';
    this.pageTitle = this.noteName || TYPE_TITLES[this.noteType];
    this.noteText = '';
    this.listItems = [{ item: '', description: '' }];
    this.checklistItems = [{ item: '', description: '', checked: false }];
    this.updateRowStates();
  }

  onNoteChange(): void {
    this.updateRowStates();
    this.logNoteData();
  }

  addListItem(): void {
    if (!this.canAddRow(this.listItems)) {
      return;
    }
    this.listItems.push({ item: '', description: '' });
    this.updateRowStates();
    this.logNoteData();
  }

  removeListItem(row: ListItemRow): void {
    this.listItems = this.listItems.filter((item) => item !== row);
    this.updateRowStates();
    this.logNoteData();
  }

  addChecklistItem(): void {
    if (!this.canAddRow(this.checklistItems)) {
      return;
    }
    this.checklistItems.push({ item: '', description: '', checked: false });
    this.updateRowStates();
    this.logNoteData();
  }

  removeChecklistItem(row: ChecklistItemRow): void {
    this.checklistItems = this.checklistItems.filter((item) => item !== row);
    this.updateRowStates();
    this.logNoteData();
  }

  toggleChecklistItem(row: ChecklistItemRow): void {
    row.checked = !row.checked;
    this.logNoteData();
  }

  private canAddRow(rows: readonly ListItemRow[]): boolean {
    if (rows.length === 0) {
      return true;
    }

    const lastRow = rows[rows.length - 1];
    return lastRow.item.trim().length > 0 || lastRow.description.trim().length > 0;
  }

  private updateRowStates(): void {
    this.hasListItems = this.listItems.length > 0;
    this.hasChecklistItems = this.checklistItems.length > 0;
    this.isAddListDisabled = !this.canAddRow(this.listItems);
    this.isAddChecklistDisabled = !this.canAddRow(this.checklistItems);
  }

  private logNoteData(): void {
    if (this.noteType === 'text') {
      console.log({ name: this.noteName, type: this.noteType, text: this.noteText });
    } else if (this.noteType === 'list') {
      console.log({
        name: this.noteName,
        type: this.noteType,
        items: this.listItems.map((row) => ({ ...row })),
      });
    } else {
      console.log({
        name: this.noteName,
        type: this.noteType,
        items: this.checklistItems.map((row) => ({ ...row })),
      });
    }
  }
}
