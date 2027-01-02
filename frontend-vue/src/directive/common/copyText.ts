/**
 * v-copyText 复制文本内容
 * Copyright (c) 2022 infoq-scaffold-backend
 */
import { DirectiveBinding } from 'vue';
import modal from '@/plugins/modal';

type CopyBindingValue = string | ((value: string) => void);

interface CopyTextElement extends HTMLElement {
  $copyCallback?: (value: string) => void;
  $copyValue?: string;
}

export default {
  beforeMount(el: CopyTextElement, { value, arg }: DirectiveBinding<CopyBindingValue>) {
    if (arg === 'callback') {
      el.$copyCallback = value as (value: string) => void;
      return;
    }
    el.$copyValue = value as string;
    el.addEventListener('click', () => {
      const text = el.$copyValue!;
      if (copyTextToClipboard(text)) el.$copyCallback?.(text);
      else modal.msgError('复制失败，请手动复制');
    });
  },
  updated(el: CopyTextElement, { value, arg }: DirectiveBinding<CopyBindingValue>) {
    if (arg !== 'callback') el.$copyValue = value as string;
  }
};

const copyTextToClipboard = (input: string) => {
  const element = document.createElement('textarea');
  const previouslyFocusedElement = document.activeElement as HTMLElement | null;
  element.value = input;

  // Prevent keyboard from showing on mobile
  element.setAttribute('readonly', '');

  element.style.contain = 'strict';
  element.style.position = 'absolute';
  element.style.left = '-9999px';
  element.style.fontSize = '12pt'; // Prevent zooming on iOS

  const selection = document.getSelection();
  const originalRange = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
  document.body.append(element);
  element.select();

  // Explicit selection workaround for iOS
  element.setSelectionRange(0, element.value.length);

  const copied = document.execCommand('copy');
  element.remove();

  if (selection && originalRange) {
    selection.removeAllRanges();
    selection.addRange(originalRange);
  }

  // Get the focus back on the previously focused element, if it exists
  previouslyFocusedElement?.focus();
  return copied;
};
