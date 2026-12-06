import { TestBed } from '@angular/core/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AddEditItemComponent } from './add-edit-item.component';

describe('AddEditItemComponent', () => {
  let component: AddEditItemComponent;
  let fixture: ComponentFixture<AddEditItemComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AddEditItemComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    fixture = TestBed.createComponent(AddEditItemComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should display only the section matching the note type', () => {
    expect(fixture.nativeElement.querySelectorAll('section.note-section').length).toBe(1);
    expect(fixture.nativeElement.querySelector('textarea.text-editor')).toBeTruthy();

    fixture.componentRef.setInput('type', 'list');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('section.note-section').length).toBe(1);
    expect(fixture.nativeElement.querySelector('table.list-table')).toBeTruthy();

    fixture.componentRef.setInput('type', 'checklist');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('section.note-section').length).toBe(1);
    expect(fixture.nativeElement.querySelector('table.checklist-table')).toBeTruthy();

    fixture.componentRef.setInput('name', 'Shopping');
    fixture.detectChanges();
    const titleEl = fixture.nativeElement.querySelector('ion-title') as HTMLElement | null;
    expect(titleEl?.textContent?.trim()).toBe('Shopping');
  });
});
