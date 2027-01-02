export interface RouteMeta {
  title?: string;
  icon?: string;
  noCache?: boolean;
  /** 内嵌网页的网址。 */
  link?: string;
  /** 详情页所属的菜单，打开时突出显示。 */
  activeMenu?: string;
}

/** 后端菜单接口返回的一项。 */
export interface AppRoute {
  path: string;
  name?: string;
  hidden?: boolean;
  /** 路由参数，JSON 格式，例如 {"status":"0"}。 */
  query?: string;
  component?: string;
  meta?: RouteMeta;
  children?: AppRoute[];
}
