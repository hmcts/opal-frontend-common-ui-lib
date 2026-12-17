# MOJ Header Component

This Angular component provides a Ministry of Justice (MOJ)-styled page header. It displays the GOV.UK logo, organisation and service names, and projected account navigation items.

## Table of Contents

- [Installation](#installation)
- [Usage](#usage)
- [Inputs](#inputs)
- [Outputs](#outputs)
- [Methods](#methods)
- [Testing](#testing)
- [Contributing](#contributing)

## Installation

```typescript
import { MojHeaderComponent } from '@components/moj/moj-header/moj-header.component';
```

## Usage

Pass the header URLs through `headerLinks`. The organisation name, service name, and navigation items are supplied through content projection. This example follows the usage in Fines:

```html
<opal-lib-moj-header [headerLinks]="headerLinks">
  <ng-container organisationName>HMCTS</ng-container>
  <ng-container serviceName>Opal</ng-container>
  <opal-lib-moj-header-navigation-item (actionClick)="handleAuthentication()">
    @if (!globalStore.authenticated()) {
      <ng-container linkText>Sign in</ng-container>
    } @else {
      <ng-container linkText>Sign out</ng-container>
    }
  </opal-lib-moj-header-navigation-item>
</opal-lib-moj-header>
```

`headerLinks` has the shape `{ govukLink, organisationLink, serviceLink }`. When `organisationLink` or `serviceLink` is empty, the corresponding name is rendered as non-link text. The navigation item emits `actionClick` when selected; its label is projected through `linkText`.

## Inputs

| Input        | Type              | Description                                                     |
| ------------ | ----------------- | --------------------------------------------------------------- |
| `headerLinks` | `IMojHeaderLinks` | URLs for the GOV.UK logo, organisation name, and service name.  |

## Outputs

The header component has no outputs. Each `opal-lib-moj-header-navigation-item` provides an `actionClick` output.

## Methods

There are no custom methods for this component.

## Testing

Unit tests for this component can be found in the `moj-header.component.spec.ts` file. To run the tests, use:

```bash
ng test
```

## Contributing

Feel free to submit issues or pull requests to improve this component.

---

This README describes the `moj-header` component API and projected content.

## Header Back link migration

The header projects primary navigation and the header Back renderer after the branded strip. Its existing default slot still projects account-navigation items into the account list. Import these components in the application shell:

```typescript
import { HeaderBackLinkComponent } from '@hmcts/opal-frontend-common/components/govuk/govuk-back-link';
import { MojHeaderComponent } from '@hmcts/opal-frontend-common/components/moj/moj-header';
import { MojPrimaryNavigationComponent } from '@hmcts/opal-frontend-common/components/moj/moj-primary-navigation';
```

```html
<opal-lib-moj-header [headerLinks]="headerLinks">
  <ng-container organisationName>HMCTS</ng-container>
  <ng-container serviceName>Opal</ng-container>
  <!-- Existing account-navigation items remain in the default slot. -->
  <opal-lib-moj-primary-navigation primaryNavigation primaryNavigationId="primary-navigation">
    <!-- Existing primary-navigation items. -->
  </opal-lib-moj-primary-navigation>
  <opal-lib-header-back-link />
</opal-lib-moj-header>
<main id="main-content">
  <!-- Global alerts and routed content remain here. -->
</main>
```

The renderer is empty when no page has registered a Back link. It places a GOV.UK Back link in a width container inside the banner, after primary navigation. Avoid wrapping `MojHeaderComponent` in another banner.

Pages register their own navigation state with `HeaderBackLinkService`. For example, these fields can go in a routed component class:

```typescript
import { computed, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { HeaderBackLink, HeaderBackLinkService } from '@hmcts/opal-frontend-common/services/header-back-link-service';

private readonly backLinks = inject(HeaderBackLinkService);
private readonly destroyRef = inject(DestroyRef);
private readonly router = inject(Router);
private readonly route = inject(ActivatedRoute);

public readonly showBack = signal(true);
private readonly backLink = computed<HeaderBackLink | null>(() =>
  this.showBack()
    ? { kind: 'route', url: this.router.createUrlTree(['../search'], { relativeTo: this.route }) }
    : null,
);
private readonly backLinkRegistration = this.backLinks.register(this.backLink, this.destroyRef);
```

The `route` mode uses `RouterLink` and accepts an already constructed `UrlTree`, optional navigation `state`, `replaceUrl` and `skipLocationChange`. Create relative URLs in the page's `ActivatedRoute` context. The `custom` mode takes a real `href` and a click callback. The renderer passes the original `MouseEvent` without preventing its default action. The page callback should call `preventDefault()` only when it takes over ordinary navigation, leaving modified and non-primary clicks to the browser. The `action` mode is for pages without a meaningful href; it uses `href="#"` and prevents hash navigation before calling the page. All modes accept `label` and `id`.

The newest active registration takes precedence. A registration is removed with its owner's `DestroyRef`, or by calling `dispose()`. A retained route can call `setActive(false)` on its registration when detached and `setActive(true)` when reattached. There is no clearing on router navigation start, so a cancelled navigation leaves the current link available. If a reused component changes its route or visibility state, update the signal supplied to `register()`.

Remove the old page-level Back link when migrating a page, otherwise it will have two. Keep global alerts inside `<main>`; they will follow the header Back link in DOM order. Check the application's spacing and skip-link target after moving navigation into the header.
