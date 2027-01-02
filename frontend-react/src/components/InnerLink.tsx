import { useState } from 'react';
import { Skeleton } from 'antd';
import { useLocation } from 'react-router-dom';

/** 内嵌网页；菜单的路由参数附加到网址。 */
export default function InnerLink({ src }: { src: string }) {
  const { search } = useLocation();
  const [loading, setLoading] = useState(true);

  return (
    <div style={{ height: 'calc(100vh - 94.5px)' }}>
      {loading && <Skeleton active paragraph={{ rows: 6 }} />}
      <iframe
        src={src + (src.includes('?') ? search.replace('?', '&') : search)}
        title="内嵌网页"
        onLoad={() => setLoading(false)}
        style={{ width: '100%', height: '100%', border: 0, display: loading ? 'none' : 'block' }}
      />
    </div>
  );
}
