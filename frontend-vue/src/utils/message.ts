import type { MessageRecipientVO } from '@/api/system/message/types';

/** 消息正文的文字：通知公告的正文是富文本，只取其中的文字，图片以“[图片]”代替 */
export const messageText = ({ content, source }: Pick<MessageRecipientVO, 'content' | 'source'>) => {
  if (!content || source !== 'system_notice') return content ?? '';
  const { body } = new DOMParser().parseFromString(content, 'text/html');
  body.querySelectorAll('img').forEach((image) => image.replaceWith('[图片]'));
  body.querySelectorAll('br, p, li, h1, h2, h3, h4, h5, h6, pre, blockquote').forEach((block) => block.after('\n'));
  return body.textContent.trim();
};
