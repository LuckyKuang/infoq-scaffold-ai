import { useEffect, useState } from 'react';
import { Button, Tooltip } from 'antd';
import SvgIcon from '@/components/SvgIcon';

export default function ScreenFull() {
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
    };
  }, []);

  const toggle = async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await document.documentElement.requestFullscreen();
    }
  };

  const title = isFullscreen ? '退出全屏' : '全屏';
  return (
    <Tooltip title={title}>
      <Button
        type="text"
        aria-label={title}
        icon={<SvgIcon iconClass={isFullscreen ? 'exit-fullscreen' : 'fullscreen'} size={18} title={title} />}
        onClick={toggle}
      />
    </Tooltip>
  );
}
