import type { CanDeactivateFn, Routes } from '@angular/router';

import type { AddEditItemComponent } from './add-edit-item/add-edit-item.component';

const flushEditorChanges: CanDeactivateFn<AddEditItemComponent> = async (
  component,
) => {
  await component.flushPendingSave();
  return true;
};

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./home/home.page').then((m) => m.HomePage),
  },
  {
    path: 'add-edit-item',
    loadComponent: () => import('./add-edit-item/add-edit-item.component').then((m) => m.AddEditItemComponent),
    canDeactivate: [flushEditorChanges],
  },
  {
    path: 'add-edit-item/:type/:id',
    loadComponent: () => import('./add-edit-item/add-edit-item.component').then((m) => m.AddEditItemComponent),
    canDeactivate: [flushEditorChanges],
  },
  {
    path: 'add-edit-item/:type',
    loadComponent: () => import('./add-edit-item/add-edit-item.component').then((m) => m.AddEditItemComponent),
    canDeactivate: [flushEditorChanges],
  },
];
