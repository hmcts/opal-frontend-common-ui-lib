import { Component, DestroyRef, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { HeaderBackLinkService, HeaderBackLink } from '@hmcts/opal-frontend-common/services/header-back-link-service';
import { MojHeaderComponent } from '../../moj/moj-header/moj-header.component';
import { HeaderBackLinkComponent } from './header-back-link.component';

@Component({
  imports: [MojHeaderComponent, HeaderBackLinkComponent],
  template: `
    <opal-lib-moj-header [headerLinks]="headerLinks">
      <ng-container organisationName>HMCTS</ng-container>
      <ng-container serviceName>Opal</ng-container>
      <li id="account-item">Account</li>
      <nav primaryNavigation id="primary-nav">Primary navigation</nav>
      <opal-lib-header-back-link />
    </opal-lib-moj-header>
    <main id="main-content">Page content</main>
  `,
})
class HeaderHostComponent {
  private readonly backLinks = inject(HeaderBackLinkService);
  private readonly destroyRef = inject(DestroyRef);

  public readonly headerLinks = { govukLink: '/', organisationLink: '', serviceLink: '' };
  public readonly source = signal<HeaderBackLink | null>(null);
  public readonly registration = this.backLinks.register(this.source, this.destroyRef);
}

describe('HeaderBackLinkComponent', () => {
  it('places projected navigation and Back inside one banner, before main', () => {
    TestBed.configureTestingModule({ imports: [HeaderHostComponent], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(HeaderHostComponent);
    const router = TestBed.inject(Router);
    fixture.componentInstance.source.set({
      kind: 'route',
      url: router.createUrlTree(['/previous'], { fragment: 'cases' }),
    });

    fixture.detectChanges();

    const banner = fixture.nativeElement.querySelector('header[role="banner"]') as HTMLElement;
    const navigation = banner.querySelector('#primary-nav') as HTMLElement;
    const back = banner.querySelector('.govuk-back-link') as HTMLAnchorElement;
    expect(fixture.nativeElement.querySelectorAll('header[role="banner"]')).toHaveLength(1);
    expect(banner.querySelector('.moj-header #account-item')).not.toBeNull();
    expect(navigation).not.toBeNull();
    expect(back.getAttribute('href')).toBe('/previous#cases');
    expect(back.textContent?.trim()).toBe('Back');
    expect(navigation.compareDocumentPosition(back) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(fixture.nativeElement.querySelector('main .govuk-back-link')).toBeNull();
    fixture.destroy();
  });

  it('renders no link without an active registration', () => {
    TestBed.configureTestingModule({ imports: [HeaderHostComponent], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(HeaderHostComponent);

    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.govuk-back-link')).toBeNull();
    fixture.destroy();
  });

  it('passes the original event to a custom link without intercepting it and keeps the anchor stable', () => {
    TestBed.configureTestingModule({ imports: [HeaderHostComponent], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(HeaderHostComponent);
    const onClick = vi.fn((event: MouseEvent) => {
      expect(event.defaultPrevented).toBe(false);
      event.preventDefault();
    });
    fixture.componentInstance.source.set({
      kind: 'custom',
      href: '/cases',
      label: 'Back to your cases',
      id: 'cases-back',
      onClick,
    });
    fixture.detectChanges();
    const anchor = fixture.nativeElement.querySelector('.govuk-back-link') as HTMLAnchorElement;
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });

    anchor.dispatchEvent(event);
    expect(onClick).toHaveBeenCalledWith(event);
    expect(anchor.id).toBe('cases-back');
    expect(anchor.textContent?.trim()).toBe('Back to your cases');

    fixture.componentInstance.source.set({ kind: 'custom', href: '/other-cases', onClick });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.govuk-back-link')).toBe(anchor);
    expect(anchor.getAttribute('href')).toBe('/other-cases');
    fixture.destroy();
  });

  it('prevents the fallback hash navigation for an action-only link', () => {
    TestBed.configureTestingModule({ imports: [HeaderHostComponent], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(HeaderHostComponent);
    const onClick = vi.fn();
    fixture.componentInstance.source.set({ kind: 'action', onClick });
    fixture.detectChanges();
    const anchor = fixture.nativeElement.querySelector('.govuk-back-link') as HTMLAnchorElement;
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });

    anchor.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(onClick).toHaveBeenCalledWith(event);
    fixture.destroy();
  });
});
