import type { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./home/home.page').then((m) => m.HomePage),
  },
  {
    path: 'add-edit-item',
    loadComponent: () => import('./add-edit-item/add-edit-item.component').then((m) => m.AddEditItemComponent),
  },
  {
    path: 'add-edit-item/:type',
    loadComponent: () => import('./add-edit-item/add-edit-item.component').then((m) => m.AddEditItemComponent),
  },
];
