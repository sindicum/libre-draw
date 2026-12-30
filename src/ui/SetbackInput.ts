import type { Messages } from '../types/messages';
import type { SetbackOperation } from '../types/operations';
import { MESSAGES_EN } from './messages';
import { addHover } from './hover';

export interface SetbackInputCallbacks {
  onSubmit(distance: number): void;
  onDistanceChange(distance: number): void;
  onOperationChange(operation: SetbackOperation): void;
}

const DEFAULT_DISTANCE_METERS = 10;

/**
 * Inline distance input and operation choice used by setback mode.
 */
export class SetbackInput {
  private container: HTMLDivElement;
  private input: HTMLInputElement;
  private operationSelect: HTMLSelectElement;
  private executeButton: HTMLButtonElement;
  private callbacks: SetbackInputCallbacks;

  constructor(callbacks: SetbackInputCallbacks, messages: Messages = MESSAGES_EN) {
    this.callbacks = callbacks;

    this.container = document.createElement('div');
    this.container.className = 'libre-draw-setback-input';
    this.applyContainerStyles();

    this.input = document.createElement('input');
    this.input.type = 'number';
    this.input.min = '0.1';
    this.input.step = '0.1';
    this.input.value = String(DEFAULT_DISTANCE_METERS);
    this.input.setAttribute('aria-label', messages.setbackDistanceInput);
    this.applyInputStyles();

    const unit = document.createElement('span');
    unit.textContent = 'm';
    unit.style.fontSize = '12px';
    unit.style.color = '#333';

    this.operationSelect = document.createElement('select');
    this.operationSelect.setAttribute('aria-label', messages.setbackOperationInput);
    const choices: [SetbackOperation, string][] = [
      ['setback', messages.setbackOperationSetback],
      ['split', messages.setbackOperationSplit],
    ];
    for (const [value, label] of choices) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      this.operationSelect.appendChild(option);
    }
    this.applySelectStyles();

    this.executeButton = document.createElement('button');
    this.executeButton.type = 'button';
    this.executeButton.textContent = messages.setbackExecute;
    this.executeButton.setAttribute('aria-label', messages.setbackExecuteLabel);
    this.applyButtonStyles();
    addHover(this.executeButton);

    this.container.appendChild(this.input);
    this.container.appendChild(unit);
    this.container.appendChild(this.operationSelect);
    this.container.appendChild(this.executeButton);

    this.input.addEventListener('input', this.handleInput);
    this.input.addEventListener('keydown', this.handleKeyDown);
    this.operationSelect.addEventListener('change', this.handleOperationChange);
    this.executeButton.addEventListener('click', this.handleExecute);

    this.setVisible(false);
  }

  getElement(): HTMLDivElement {
    return this.container;
  }

  /**
   * Show a distance set elsewhere. Does not run the callbacks: the caller
   * already holds the value, and echoing it back would loop.
   * @param meters - Distance in meters.
   */
  setDistance(meters: number): void {
    this.input.value = String(meters);
  }

  /** Show an operation chosen elsewhere. Does not run the callbacks. */
  setOperation(operation: SetbackOperation): void {
    this.operationSelect.value = operation;
  }

  setVisible(visible: boolean): void {
    this.container.style.display = visible ? 'inline-flex' : 'none';
  }

  /**
   * Set the popup position relative to the setback button.
   * @param side - 'left' to appear on the left, 'right' to appear on the right.
   */
  setPosition(side: 'left' | 'right'): void {
    if (side === 'left') {
      this.container.style.right = '100%';
      this.container.style.left = '';
      this.container.style.marginRight = '8px';
      this.container.style.marginLeft = '';
    } else {
      this.container.style.left = '100%';
      this.container.style.right = '';
      this.container.style.marginLeft = '8px';
      this.container.style.marginRight = '';
    }
  }

  destroy(): void {
    this.input.removeEventListener('input', this.handleInput);
    this.input.removeEventListener('keydown', this.handleKeyDown);
    this.operationSelect.removeEventListener('change', this.handleOperationChange);
    this.executeButton.removeEventListener('click', this.handleExecute);
    this.container.remove();
  }

  private handleInput = (): void => {
    const distance = this.parseDistance();
    if (distance !== null) {
      this.callbacks.onDistanceChange(distance);
    }
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter') return;

    const distance = this.parseDistance();
    if (distance !== null) {
      this.callbacks.onSubmit(distance);
    }
  };

  private handleOperationChange = (): void => {
    this.callbacks.onOperationChange(this.operationSelect.value as SetbackOperation);
  };

  private handleExecute = (): void => {
    const distance = this.parseDistance();
    if (distance !== null) {
      this.callbacks.onSubmit(distance);
    }
  };

  private parseDistance(): number | null {
    const value = Number(this.input.value);
    if (!Number.isFinite(value) || value <= 0) {
      return null;
    }
    return value;
  }

  private applyContainerStyles(): void {
    const s = this.container.style;
    s.position = 'absolute';
    s.top = '0';
    s.display = 'inline-flex';
    s.alignItems = 'center';
    s.gap = '6px';
    s.padding = '4px 6px';
    s.background = 'rgba(255, 255, 255, 0.95)';
    s.border = '1px solid #d0d7de';
    s.borderRadius = '4px';
    s.pointerEvents = 'auto';
    s.whiteSpace = 'nowrap';
  }

  private applyInputStyles(): void {
    const s = this.input.style;
    s.width = '64px';
    s.height = '44px';
    s.boxSizing = 'border-box';
    s.border = '1px solid #c8c8c8';
    s.borderRadius = '4px';
    s.padding = '0 6px';
    s.fontSize = '14px';
  }

  private applySelectStyles(): void {
    const s = this.operationSelect.style;
    s.height = '44px';
    s.border = '1px solid #c8c8c8';
    s.borderRadius = '4px';
    s.background = '#fff';
    s.padding = '0 4px';
    s.fontSize = '14px';
  }

  private applyButtonStyles(): void {
    const s = this.executeButton.style;
    // The toolbar's touch target size, as for the union execute button.
    s.minWidth = '44px';
    s.height = '44px';
    s.border = '1px solid #c8c8c8';
    s.borderRadius = '4px';
    s.background = '#fff';
    s.padding = '0 8px';
    s.cursor = 'pointer';
    s.fontSize = '14px';
  }
}
