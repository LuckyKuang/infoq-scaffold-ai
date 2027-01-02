import { type ChangeEvent, useEffect, useRef } from 'react';
import Quill from 'quill';
import 'quill/dist/quill.snow.css';
import './Editor.css';
import { uploadOss } from '@/api/system/oss';
import modal from '@/utils/modal';

type EditorProps = {
  value?: string | null;
  height?: number;
  minHeight?: number;
  readOnly?: boolean;
  /** 图片大小上限（MB），0 表示不限制。 */
  fileSize?: number;
  onChange?: (value: string) => void;
};

// 与 Vue 端的工具栏一致，两端编辑的内容可以互相打开
const toolbar = [
  ['bold', 'italic', 'underline', 'strike'],
  ['blockquote', 'code-block'],
  [{ list: 'ordered' }, { list: 'bullet' }],
  [{ indent: '-1' }, { indent: '+1' }],
  [{ size: ['small', false, 'large', 'huge'] }],
  [{ header: [1, 2, 3, 4, 5, 6, false] }],
  [{ color: [] }, { background: [] }],
  [{ align: [] }],
  ['clean'],
  ['link', 'image', 'video']
];

export default function Editor({ value, height = 400, minHeight = 400, readOnly = false, fileSize = 5, onChange }: EditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const quillRef = useRef<Quill>(null);
  const contentRef = useRef('');
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  useEffect(() => {
    const host = hostRef.current!;
    const quill = new Quill(host.appendChild(document.createElement('div')), {
      theme: 'snow',
      bounds: document.body,
      placeholder: '请输入内容',
      modules: { toolbar: { container: toolbar, handlers: { image: () => fileRef.current!.click() } } }
    });
    quill.on('text-change', () => {
      contentRef.current = quill.root.innerHTML;
      onChangeRef.current?.(contentRef.current);
    });
    quillRef.current = quill;
    return () => {
      contentRef.current = '';
      host.replaceChildren();
    };
  }, []);

  useEffect(() => {
    const quill = quillRef.current!;
    const html = value || '';
    if (html !== contentRef.current) {
      contentRef.current = html;
      quill.setContents(quill.clipboard.convert({ html }), 'silent');
    }
  }, [value]);

  useEffect(() => {
    const container = quillRef.current!.container;
    container.style.height = height ? `${height}px` : '';
    container.style.minHeight = minHeight ? `${minHeight}px` : '';
  }, [height, minHeight]);

  useEffect(() => quillRef.current!.enable(!readOnly), [readOnly]);

  const insertImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files![0];
    // 允许再次选择同一张图片
    event.target.value = '';
    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      modal.msgError('图片格式错误!');
      return;
    }
    if (fileSize && file.size / 1024 / 1024 > fileSize) {
      modal.msgError(`上传文件大小不能超过 ${fileSize} MB!`);
      return;
    }
    modal.loading('正在上传文件，请稍候...');
    try {
      const response = await uploadOss(file);
      const quill = quillRef.current!;
      // 在光标位置插入图片，光标移到图片之后
      const { index } = quill.selection.savedRange;
      quill.insertEmbed(index, 'image', response.data.url);
      quill.setSelection(index + 1);
    } finally {
      modal.closeLoading();
    }
  };

  return (
    <div className="rich-editor">
      <input ref={fileRef} type="file" accept="image/jpeg,image/png" aria-label="插入图片" style={{ display: 'none' }} onChange={insertImage} />
      <div ref={hostRef} />
    </div>
  );
}
