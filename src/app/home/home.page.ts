import { Component, ViewChild, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IonContent, IonFab, IonHeader, IonIcon, IonModal, IonTitle, IonToolbar } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { add, chevronDown } from 'ionicons/icons';

import type { NoteType } from '../services/sqlite';

export interface NoteTypeOption {
  name: string;
  type: NoteType;
}

@Component({
  selector: 'app-home',
  templateUrl: 'home.page.html',
  styleUrls: ['home.page.scss'],
  imports: [FormsModule, IonContent, IonFab, IonHeader, IonIcon, IonModal, IonTitle, IonToolbar],
})
export class HomePage {
  @ViewChild('createModal') createModal?: IonModal;

  private readonly router = inject(Router);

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

  constructor() {
    addIcons({ add, chevronDown });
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
    this.isTypeDropdownOpen = false;
    await this.createModal?.dismiss();
    await this.router.navigate(['/add-edit-item', this.selectedType], {
      queryParams: { name: trimmedName },
    });
  }
}
