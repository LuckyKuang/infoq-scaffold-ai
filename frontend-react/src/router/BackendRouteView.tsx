import { Suspense } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Spin } from 'antd';
import InnerLink from '@/components/InnerLink';
import { resolvePageComponent } from '@/router/component-map';
import { usePermissionStore } from '@/store/modules/permission';
import { isHttp } from '@/utils/validate';

/** 当前地址对应的页面；菜单中没有的地址显示 404。 */
export default function BackendRouteView() {
  const { pathname } = useLocation();
  const page = usePermissionStore((state) => state.getPage(pathname));

  // 目录没有自己的页面，进入其中第一个可以显示的
  const first = page?.children?.find((child) => !child.hidden && !isHttp(child.path));
  if (first) return <Navigate to={first.path} replace />;

  if (page?.component === 'InnerLink') return <InnerLink src={page.meta!.link!} />;

  const Page = resolvePageComponent(page?.component);
  return (
    <Suspense fallback={<Spin />}>
      <Page />
    </Suspense>
  );
}
