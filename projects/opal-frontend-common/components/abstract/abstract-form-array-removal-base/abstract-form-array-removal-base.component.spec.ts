import type { Type } from '@angular/core';
import { FormArray, FormControl, FormGroup } from '@angular/forms';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { GlobalStore } from '@hmcts/opal-frontend-common/stores/global';
import { GLOBAL_BACK_LINK_STATE } from '@hmcts/opal-frontend-common/stores/global/constants';
import { AbstractFormArrayRemovalComponent } from './abstract-form-array-removal-base.component';
import { of } from 'rxjs';
import { describe, beforeEach, afterAll, it, expect, vi } from 'vitest';

class TestAbstractFormArrayRemovalComponent extends AbstractFormArrayRemovalComponent {
  public registerBackLink(path: string): void {
    this.setBackLink(path);
  }
}

describe('AbstractFormArrayRemovalBase', () => {
  let component: TestAbstractFormArrayRemovalComponent | null;
  let fixture: ComponentFixture<TestAbstractFormArrayRemovalComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestAbstractFormArrayRemovalComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            parent: of('manual-account-creation'),
          },
        },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(TestAbstractFormArrayRemovalComponent);
    component = fixture.componentInstance;
  });

  afterAll(() => {
    component = null;
    TestBed.resetTestingModule();
  });

  it('renders an undecorated subclass imported into TestBed', () => {
    fixture.detectChanges();

    expect(fixture.componentInstance).toBeInstanceOf(TestAbstractFormArrayRemovalComponent);
    expect(fixture.nativeElement.textContent).toBe('');
  });

  it('registers a Back link through the removal base and clears it when the fixture is destroyed', () => {
    const store = TestBed.inject(GlobalStore);
    const path = '/previous';
    expect(store.pageBackLink()).toEqual(GLOBAL_BACK_LINK_STATE);

    fixture.componentInstance.registerBackLink(path);
    fixture.detectChanges();
    expect(store.pageBackLink().path).toBe(path);

    fixture.destroy();

    expect(store.pageBackLink()).toEqual(GLOBAL_BACK_LINK_STATE);
  });

  it('should retrieve control value or default value when control does not exist', () => {
    if (!component) {
      throw new Error('component returned null');
    }

    const formArray = new FormArray([new FormGroup({ field: new FormControl('test') })]);
    const value = component['getFormArrayControlValue'](formArray, 'field', 0, 'default');
    expect(value).toBe('test');

    const formArray1 = new FormArray([new FormGroup({ field: new FormControl('0') })]);
    const valueNumber = component['getFormArrayControlValue'](formArray1, 'field', 0, 0);
    expect(valueNumber).toBe(0);

    const missingValue = component['getFormArrayControlValue'](formArray, 'missingField', 0, 'default');
    expect(missingValue).toBe('default');
  });

  it('should remove control and renumber the remaining controls', () => {
    if (!component) {
      throw new Error('component returned null');
    }

    const formArray = new FormArray([
      new FormGroup({ dynamicField_field_0: new FormControl('first') }),
      new FormGroup({ dynamicField_field_1: new FormControl('removed') }),
      new FormGroup({ dynamicField_field_2: new FormControl('last') }),
    ]);

    component['removeControlAndRenumber'](formArray, 1, ['field'], 'dynamicField');

    expect(formArray.getRawValue()).toEqual([{ dynamicField_field_0: 'first' }, { dynamicField_field_1: 'last' }]);
  });

  it('should renumber the controls in a FormArray', () => {
    if (!component) {
      throw new Error('component returned null');
    }

    const formArray = new FormArray([
      new FormGroup({ dynamicField_field_0: new FormControl('first') }),
      new FormGroup({
        dynamicField_field_2: new FormControl('second'),
        dynamicField_optional_2: new FormControl('optional value'),
      }),
      new FormGroup({ dynamicField_field_3: new FormControl('third') }),
    ]);

    component['renumberControls'](formArray, 1, ['field', 'optional'], 'dynamicField');

    expect(formArray.getRawValue()).toEqual([
      { dynamicField_field_0: 'first' },
      { dynamicField_field_1: 'second', dynamicField_optional_1: 'optional value' },
      { dynamicField_field_2: 'third' },
    ]);
  });

  it('should update control keys in a form group', () => {
    if (!component) {
      throw new Error('component returned null');
    }

    const formGroup = new FormGroup({
      dynamicField_field1_1: new FormControl('value1'),
      dynamicField_field2_1: new FormControl('value2'),
      dynamicField_field3_1: new FormControl('value3'),
    });

    component['updateControlKeys'](formGroup, 0, ['field1', 'field2', 'field3'], 'dynamicField');

    expect(formGroup.getRawValue()).toEqual({
      dynamicField_field1_0: 'value1',
      dynamicField_field2_0: 'value2',
      dynamicField_field3_0: 'value3',
    });
  });

  it('creates the base through its Angular factory and navigates to the supplied route', () => {
    const baseFixture = TestBed.createComponent(
      AbstractFormArrayRemovalComponent as Type<AbstractFormArrayRemovalComponent>,
    );
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    baseFixture.componentInstance.handleRoute('/previous', true);

    expect(navigate).toHaveBeenCalledWith(['/previous']);
    baseFixture.destroy();
  });

  it('should navigate to account-details page on handleRoute', () => {
    if (!component) {
      throw new Error('component returned null');
    }

    const routerSpy = vi.spyOn(component['router'], 'navigate').mockResolvedValue(true);
    component.handleRoute('test');
    expect(routerSpy).toHaveBeenCalledWith(['test'], { relativeTo: component['activatedRoute'].parent });
  });

  it('should navigate to relative route', () => {
    if (!component) {
      throw new Error('component returned null');
    }

    const routerSpy = vi.spyOn(component['router'], 'navigate').mockResolvedValue(true);
    component.handleRoute('test', true);
    expect(routerSpy).toHaveBeenCalledWith(['test']);
  });

  it('should navigate to relative route with event', () => {
    if (!component) {
      throw new Error('component returned null');
    }

    const routerSpy = vi.spyOn(component['router'], 'navigate').mockResolvedValue(true);
    const event = {
      preventDefault: vi.fn().mockName('event.preventDefault'),
    } as unknown as Event;

    component.handleRoute('test', true, event);

    expect(routerSpy).toHaveBeenCalledWith(['test']);
    expect(event.preventDefault).toHaveBeenCalled();
  });
});
