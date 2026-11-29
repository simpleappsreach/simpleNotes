
import { Component, CUSTOM_ELEMENTS_SCHEMA, inject } from '@angular/core';
import type { OnInit } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { IonApp, IonRouterOutlet } from '@ionic/angular';

import { SQLiteService } from './services/sqlite';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  imports: [IonApp, IonRouterOutlet],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
export class AppComponent implements OnInit {
  isWeb = Capacitor.getPlatform() === 'web';
  private readonly sqliteService = inject(SQLiteService);

  async ngOnInit(): Promise<void> {
    try {
      await this.sqliteService.initialize();
      console.log('SQLite database initialized successfully');
    } catch (error) {
      console.error('SQLite initialization failed:', error);
    }
  }
}
