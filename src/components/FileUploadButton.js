/**
 * FileUploadButton - Vanilla JS component for uploading files
 * Reusable button with hidden file input for the Oracle section
 * 
 * Usage (from src/dashboards): import { FileUploadButton } from '../components/FileUploadButton.js';
 *        FileUploadButton({ onFileSelect, accept, hint, disabled })
 * 
 * The onFileSelect callback receives the selected File object.
 * It's up the caller to handle the file (send to API, show preview, etc).
 */
export function FileUploadButton({ onFileSelect, accept = 'image/*,application/pdf', hint = 'Carica foto o file per l\'analisi', disabled = false } = {}) {
  // Create the container
  const container = document.createElement('div');
  container.style.display = 'inline-flex';
  container.style.alignItems = 'center';
  container.style.gap = '8px';

  // Create the hidden file input
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = accept;
  fileInput.style.display = 'none';
  fileInput.autoFocus = true;
  fileInput.addEventListener('change', async (e) => {
    const selected = e.target.files?.[0];
    if (selected && onFileSelect) {
      await onFileSelect(selected);
    }
  });

  // Create the button
  const button = document.createElement('button');
  button.type = 'button';
  button.disabled = disabled;
  button.style.cssText = [
    'display: inline-flex',
    'align-items: center',
    'justify-content: center',
    'width: 44px',
    'height: 44px',
    'border: 1px solid #ddd',
    'border-radius: 8px',
    'background: #fff',
    'cursor: ' + (disabled ? 'not-allowed' : 'pointer'),
    'font-size: 1.25rem',
    'color: #555',
    'transition: border-color 0.2s',
  ].join(';');
  button.setAttribute('aria-label', disabled ? 'Caricamento disabilitato' : 'Carica foto o file');
  button.textContent = '+'; // Default label - " + " button as requested

  // Button click triggers the hidden file input
  button.addEventListener('click', () => fileInput.click());

  // Handle disabled state styling
  const updateDisabledState = (isDisabled) => {
    button.disabled = isDisabled;
    button.style.cursor = isDisabled ? 'not-allowed' : 'pointer';
    button.setAttribute('aria-label', isDisabled ? 'Caricamento disabilitato' : 'Carica foto o file');
  };

  // Append elements
  container.appendChild(fileInput);
  container.appendChild(button);

  // Add hint if provided
  if (hint) {
    const span = document.createElement('span');
    span.style.cssText = [
      'margin-left: 8px',
      'font-size: 0.875rem',
      'color: #666',
      'white-space: nowrap',
    ].join(';');
    span.textContent = hint;
    container.appendChild(span);
  }

  // Public method to enable/disable
  container.setDisabled = (value) => {
    updateDisabledState(value);
    fileInput.disabled = value;
  };

  // Public method to get the file input (for programmatic use)
  container.getFileInput = () => fileInput;

  return container;
}