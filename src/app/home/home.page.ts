import { Component } from '@angular/core';
import {
  IonContent,
  IonFab,
  IonHeader,
  IonIcon,
  IonTitle,
  IonToolbar,
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import { add, checkbox, close, list, text } from 'ionicons/icons';

@Component({
  selector: 'app-home',
  templateUrl: 'home.page.html',
  styleUrls: ['home.page.scss'],
  imports: [
    IonContent,
    IonFab,
    IonHeader,
    IonIcon,
    IonTitle,
    IonToolbar,
  ],
})
export class HomePage {
  isOptionsOpen = false;
  readonly options = [
    { name: 'Text', icon: 'text' },
    { name: 'List', icon: 'list' },
    { name: 'Checklist', icon: 'checkbox' },
  ] as const;

  constructor() {
    addIcons({ add, checkbox, close, list, text });
  }

  toggleOptions(): void {
    this.isOptionsOpen = !this.isOptionsOpen;
  }

  selectOption(name: 'Text' | 'List' | 'Checklist'): void {
    console.log(name);
    this.isOptionsOpen = false;
  }
}
