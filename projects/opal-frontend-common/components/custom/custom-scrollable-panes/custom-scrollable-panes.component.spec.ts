import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CustomScrollablePanesComponent } from './custom-scrollable-panes.component';
import { describe, beforeEach, it, expect } from 'vitest';

@Component({
  template: `
    <opal-lib-custom-scrollable-panes [height]="height">
      <p class="test-content">Scrollable content</p>
    </opal-lib-custom-scrollable-panes>
  `,
  standalone: true,
  imports: [CustomScrollablePanesComponent],
})
class TestHostComponent {
  height = '100%';
}

describe('CustomScrollablePanesComponent', () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let hostComponent: TestHostComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestHostComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(TestHostComponent);
    hostComponent = fixture.componentInstance;
  });

  it('should render projected content', () => {
    fixture.detectChanges();
    const projected = fixture.nativeElement.querySelector('.test-content');
    expect(projected?.textContent).toContain('Scrollable content');
  });

  it('should have the correct CSS class applied', () => {
    fixture.detectChanges();
    const scrollWrapper = fixture.nativeElement.querySelector('.custom-scrollable-pane');
    expect(scrollWrapper).toBeTruthy();
  });

  it('should apply the correct height when height input is set', () => {
    hostComponent.height = '300px';
    fixture.detectChanges();
    const scrollWrapper = fixture.nativeElement.querySelector('.custom-scrollable-pane');
    expect(getComputedStyle(scrollWrapper).height).toBe('300px');
    expect(scrollWrapper.hasAttribute('style')).toBe(false);
  });

  it('should let the browser ignore an invalid height', () => {
    hostComponent.height = 'invalid-value';
    fixture.detectChanges();
    const scrollWrapper = fixture.nativeElement.querySelector('.custom-scrollable-pane');
    expect(getComputedStyle(scrollWrapper).height).toBe('auto');
  });

  it('should fallback to default height when no value is provided', () => {
    fixture.detectChanges();
    const scrollWrapper = fixture.nativeElement.querySelector('.custom-scrollable-pane');
    expect(getComputedStyle(scrollWrapper).height).toBe('100%');
  });
});
