import { useSettingsStore } from '@/store/modules/settings';
import { useTagsViewStore } from '@/store/modules/tagsView';
import { useUserStore } from '@/store/modules/user';
import ProfilePage from '@/pages/system/user/profile';
import { currentPath, open } from '../../support/app';
import { backend, fail, ok, page } from '../../support/backend';
import { navigations } from '../../support/browser';
import { expectSavesOnce } from '../../support/form';
import { confirm, confirmation, dismiss, messages, Screen, settle } from '../../support/screen';

// 图片读取完成、裁剪组件能给出选定区域之后，才可以提交
const cropping = vi.hoisted(() => ({ ready: true }));

// 裁剪组件依赖真实的图片尺寸，这里只替换它；页面负责按选定区域裁剪并上传
vi.mock('react-easy-crop', async () => {
  const { createElement, useEffect, useRef } = await import('react');
  return {
    default: function Cropper({ image, crop, zoom, rotation, onCropChange, onZoomChange, onRotationChange, onCropComplete }: Record<string, any>) {
      const complete = useRef(onCropComplete);
      complete.current = onCropComplete;
      useEffect(() => {
        if (cropping.ready) complete.current({}, { x: 10, y: 20, width: 120, height: 120 });
      }, [image, zoom, rotation]);
      return createElement(
        'div',
        {
          className: 'cropper',
          'data-image': image,
          'data-position': `${crop.x},${crop.y}`,
          // 真实组件支持拖动、滚轮缩放和双指旋转
          onMouseDown: () => onCropChange({ x: 30, y: 40 }),
          onWheel: () => onZoomChange(2),
          onTouchMove: () => onRotationChange(45)
        },
        `缩放 ${Number(zoom.toFixed(1))} 旋转 ${rotation}`
      );
    }
  };
});
/** 可以读取的图片；地址中含 broken 的读取失败。 */
class LoadedImage extends EventTarget {
  width = 400;
  height = 300;
  url = '';
  attributes: Record<string, string> = {};
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  set src(url: string) {
    this.url = url;
    queueMicrotask(() => this.dispatchEvent(new Event(url.includes('broken') ? 'error' : 'load')));
  }
}

const user = {
  userId: 7,
  userName: 'tom',
  nickName: '汤姆',
  phonenumber: '13800138000',
  email: 'tom@example.com',
  sex: '0',
  deptName: '研发部',
  createTime: '2027-01-01 08:00:00'
};
const github = { identityId: 11, providerName: 'GitHub', status: '0', lastLoginTime: '2027-01-02 09:00:00', passwordConfirmationRequired: true };
const linuxdo = { identityId: 12, providerName: 'LINUX DO', status: '1', lastLoginTime: '', passwordConfirmationRequired: false };
const device = {
  tokenId: 'token-1',
  deviceType: 'pc',
  ipaddr: '127.0.0.1',
  loginLocation: '内网IP',
  os: 'OSX',
  browser: 'Chrome',
  loginTime: Date.parse('2027-01-01T08:00:00')
};

describe('个人中心', () => {
  beforeEach(() => {
    backend
      .on('GET /system/user/profile', ok({ user, roleGroup: '审计员', postGroup: '工程师' }))
      .on('GET /monitor/online', page([device]))
      .on('GET /system/user/profile/oauth/identities', ok([github, linuxdo]))
      .on(
        'GET /auth/oauth/providers',
        ok([
          { providerCode: 'github', providerName: 'GitHub' },
          { providerCode: 'linuxdo', providerName: 'LINUX DO' }
        ])
      );
  });

  const serveAvatar = (avatar: string) => backend.on('GET /system/user/profile', ok({ user: { ...user, avatar }, roleGroup: '', postGroup: '' }));

  const openPage = async (tab?: string) => {
    const screen = await open(ProfilePage, { permissions: [], roles: ['common'], userId: 7, at: '/user/profile' });
    if (tab) await screen.tab(tab);
    backend.forget();
    return screen;
  };

  /** 点击“关闭”后，只去掉个人中心的标签页，并离开该页面。 */
  const expectCloses = async (screen: Screen) => {
    const paths = ['/system/user', '/user/profile', '/system/role'];
    useTagsViewStore.setState({ visitedViews: paths.map((path) => ({ path, fullPath: path, title: path })) });

    await screen.click('关闭');

    expect(useTagsViewStore.getState().visitedViews.map((view) => view.path)).toEqual(['/system/user', '/system/role']);
    expect(currentPath()).toBe('/index');
  };

  it('显示个人信息', async () => {
    const screen = await openPage();

    expect(screen.findAll('.ant-card li').map((item) => item.textContent)).toEqual([
      '用户名称tom',
      '手机号码13800138000',
      '用户邮箱tom@example.com',
      '所属部门研发部 / 工程师',
      '所属角色审计员',
      '创建日期2027-01-01 08:00:00'
    ]);
    expect(screen.values('用户昵称', '手机号码', '邮箱', '性别')).toEqual({
      用户昵称: '汤姆',
      手机号码: '13800138000',
      邮箱: 'tom@example.com',
      性别: '男'
    });
  });

  it('深色模式下个人信息使用另一套文字和边框颜色', async () => {
    const screen = await openPage();
    const colors = () => {
      const item = screen.find('ul li') as HTMLElement;
      return [item.style.color, item.style.borderBottomColor, item.querySelector('span')!.style.color];
    };
    const light = colors();
    useSettingsStore.setState({ dark: true });
    await settle();
    const dark = colors();

    expect(light).toEqual(['rgb(96, 98, 102)', 'rgb(240, 240, 240)', 'rgb(48, 49, 51)']);
    expect(dark.filter((color, index) => !color || color === light[index])).toEqual([]);
  });

  it('没有部门时不显示部门和岗位', async () => {
    backend.on('GET /system/user/profile', ok({ user: { ...user, deptName: '' }, roleGroup: '', postGroup: '工程师' }));

    const screen = await openPage();

    expect(screen.text()).not.toContain('/ 工程师');
  });

  describe('基本资料', () => {
    beforeEach(() => backend.on('PUT /system/user/profile'));

    it('保存修改后的内容', async () => {
      const screen = await openPage();
      await screen.fill({ 用户昵称: '汤米', 手机号码: '13900139000', 邮箱: 'tommy@example.com', 性别: '女' });

      await screen.click('保存');

      expect(backend.last('PUT /system/user/profile').body).toEqual({
        nickName: '汤米',
        phonenumber: '13900139000',
        email: 'tommy@example.com',
        sex: '1'
      });
      expect(messages()).toEqual(['修改成功']);
      expect(backend.calls('GET /system/user/profile')).toHaveLength(1);
    });

    it('为空或格式错误时提示，不提交', async () => {
      const screen = await openPage();
      await screen.fill({ 用户昵称: '', 手机号码: '', 邮箱: '' });
      await screen.click('保存');
      expect(await screen.errors()).toEqual({ 用户昵称: '用户昵称不能为空', 手机号码: '手机号码不能为空', 邮箱: '邮箱地址不能为空' });

      await screen.fill({ 用户昵称: 'x', 手机号码: '12345678901', 邮箱: 'a@' });
      await screen.click('保存');
      expect(await screen.errors()).toEqual({ 手机号码: '请输入正确的手机号码', 邮箱: '请输入正确的邮箱地址' });

      expect(['用户昵称', '手机号码', '邮箱'].map((label) => screen.field(label).limit)).toEqual([30, 11, 50]);
      expect(backend.calls()).toEqual([]);
    });

    it('关闭后离开个人中心', async () => {
      await expectCloses(await openPage());
    });
  });

  describe('修改密码', () => {
    beforeEach(() => backend.on('PUT /system/user/profile/updatePwd'));
    const good = { 旧密码: 'Old@1234', 新密码: 'New@1234', 确认密码: 'New@1234' };

    it('提交旧密码和新密码', async () => {
      const screen = await openPage('修改密码');
      await screen.fill(good);

      await screen.click('保存');

      expect(backend.last('PUT /system/user/profile/updatePwd').body).toEqual({ oldPassword: 'Old@1234', newPassword: 'New@1234' });
      expect(messages()).toEqual(['修改成功']);
      expect(screen.values('旧密码', '新密码', '确认密码')).toEqual({ 旧密码: '', 新密码: '', 确认密码: '' });
    });

    it('为空时提示', async () => {
      const screen = await openPage('修改密码');

      await screen.click('保存');

      expect(await screen.errors()).toEqual({ 旧密码: '旧密码不能为空', 新密码: '新密码不能为空', 确认密码: '确认密码不能为空' });
      expect(backend.calls()).toEqual([]);
    });

    it.each([
      [{ 新密码: 'New@123', 确认密码: 'New@123' }, { 新密码: '密码长度必须介于 8 和 30 之间' }],
      [{ 新密码: 'new@1234', 确认密码: 'new@1234' }, { 新密码: '密码必须包含大写字母、小写字母、数字和特殊字符（@$!%*?&）' }],
      [{ 确认密码: 'New@12345' }, { 确认密码: '两次输入的密码不一致' }]
    ])('不符合要求时提示 %j', async (values, errors) => {
      const screen = await openPage('修改密码');
      await screen.fill({ ...good, ...values });

      await screen.click('保存');

      expect(await screen.errors()).toEqual(errors);
      expect(backend.calls()).toEqual([]);
    });

    it('旧密码错误时只提示一次；关闭后离开个人中心', async () => {
      backend.on('PUT /system/user/profile/updatePwd', fail('修改密码失败，旧密码错误'));
      const screen = await openPage('修改密码');
      await screen.fill(good);
      await screen.click('保存');
      expect(messages()).toEqual(['修改密码失败，旧密码错误']);

      await expectCloses(screen);
    });
  });

  describe('在线设备', () => {
    it('列出设备，确认后删除并刷新列表', async () => {
      backend.on('DELETE /monitor/online/myself/:id');
      const screen = await openPage('在线设备');
      const [row] = screen.rows();
      expect(row.values()).toEqual({
        设备类型: 'PC',
        主机: '127.0.0.1',
        登录地点: '内网IP',
        操作系统: 'OSX',
        浏览器: 'Chrome',
        登录时间: '2027-01-01 08:00:00'
      });

      await row.click('删除');
      expect(confirmation()).toBe('删除设备后，在该设备登录需要重新进行验证');
      expect(backend.calls()).toEqual([]);
      await confirm();

      expect(backend.last('DELETE /monitor/online/myself/:id').path).toBe('/monitor/online/myself/token-1');
      expect(messages()).toEqual(['删除成功']);
      expect(backend.calls('GET /monitor/online')).toHaveLength(1);
    });

    it('取消确认时不删除，后端拒绝时只提示一次', async () => {
      const screen = await openPage('在线设备');
      await screen.rows()[0].click('删除');
      await dismiss();
      expect(backend.calls()).toEqual([]);

      backend.on('DELETE /monitor/online/myself/:id', fail('设备已离线'));
      await screen.rows()[0].click('删除');
      await confirm();

      expect(messages()).toEqual(['设备已离线']);
    });
  });

  describe('账号关联', () => {
    it('列出已绑定的第三方账号', async () => {
      const screen = await openPage('账号关联');

      expect(screen.findAll('.ant-card-small').map((card) => card.textContent)).toEqual([
        'GitHub已绑定解绑最近登录：2027-01-02 09:00:00',
        'LINUX DO已停用解绑尚未使用该身份登录'
      ]);
    });

    it('没有绑定且没有可用平台时，提示并禁止绑定', async () => {
      backend.on('GET /system/user/profile/oauth/identities', ok([])).on('GET /auth/oauth/providers', ok([]));

      const screen = await openPage('账号关联');

      expect(screen.text()).toContain('尚未绑定第三方账号');
      expect(screen.isDisabled('绑定第三方账号')).toBe(true);
    });

    it('选择平台后前往授权，完成后回到个人中心', async () => {
      backend.on('GET /system/user/profile/oauth/:provider/bind/authorize', ok('https://github.com/login/oauth'));
      const screen = await openPage('账号关联');
      await screen.click('绑定第三方账号');
      const dialog = screen.dialog();
      await dialog.click('确定');
      expect(await dialog.errors()).toEqual({ 第三方平台: '请选择第三方平台' });
      expect(backend.calls()).toEqual([]);

      expect(await dialog.field('第三方平台').options()).toEqual(['GitHub', 'LINUX DO']);
      await dialog.fill({ 第三方平台: 'GitHub' });
      await dialog.click('确定');

      const request = backend.last('GET /system/user/profile/oauth/:provider/bind/authorize');
      expect([request.params.provider, request.query]).toEqual(['github', { redirect: '/user/profile' }]);
      expect(navigations).toEqual(['https://github.com/login/oauth']);
    });

    it('获取授权地址期间不能重复提交，网络中断后可以重试', async () => {
      const screen = await openPage('账号关联');
      await screen.click('绑定第三方账号');
      await screen.dialog().fill({ 第三方平台: 'GitHub' });

      await expectSavesOnce(screen.dialog(), 'GET /system/user/profile/oauth/:provider/bind/authorize');
    });

    it('获取授权地址失败后可以重试或取消', async () => {
      backend.on('GET /system/user/profile/oauth/:provider/bind/authorize', fail('平台未启用'));
      const screen = await openPage('账号关联');
      await screen.click('绑定第三方账号');
      await screen.dialog().fill({ 第三方平台: 'GitHub' });
      await screen.dialog().click('确定');
      expect(messages()).toEqual(['平台未启用']);
      expect(screen.dialog().isDisabled('确定')).toBe(false);

      await screen.dialog().click('取消');
      expect(screen.hasDialog()).toBe(false);
      await screen.click('绑定第三方账号');
      await screen.dialog().close();

      expect(screen.hasDialog()).toBe(false);
      expect(navigations).toEqual([]);
    });

    describe('解绑', () => {
      const UNBIND = 'POST /system/user/profile/oauth/identities/:id/unbind';
      beforeEach(() => backend.on(UNBIND));
      const unbind = (screen: Screen, name: string) =>
        new Screen(() => screen.findAll('.ant-card-small').find((card) => card.textContent.startsWith(name))!).click('解绑');

      it('需要密码时必须填写当前密码，成功后刷新', async () => {
        const screen = await openPage('账号关联');
        await unbind(screen, 'GitHub');
        const dialog = screen.dialog();
        expect(dialog.text()).toContain('确认解绑 GitHub？');
        await dialog.click('确定');
        expect(await dialog.errors()).toEqual({ 当前密码: '请输入当前密码' });
        expect(backend.calls()).toEqual([]);

        await dialog.fill({ 当前密码: 'Old@1234' });
        await dialog.click('确定');

        expect(backend.last(UNBIND)).toMatchObject({ params: { id: '11' }, body: { currentPassword: 'Old@1234' } });
        expect(screen.hasDialog()).toBe(false);
        expect(backend.calls('GET /system/user/profile/oauth/identities')).toHaveLength(1);
      });

      it('解绑成功后再解绑其他账号，需要重新输入密码', async () => {
        backend.on('GET /system/user/profile/oauth/identities', ok([github, { ...linuxdo, passwordConfirmationRequired: true }]));
        const screen = await openPage('账号关联');
        await unbind(screen, 'GitHub');
        await screen.dialog().fill({ 当前密码: 'Old@1234' });
        await screen.dialog().click('确定');

        await unbind(screen, 'LINUX DO');

        expect(screen.dialog().field('当前密码').value()).toBe('');
      });

      it('不需要密码时直接确认', async () => {
        const screen = await openPage('账号关联');
        await unbind(screen, 'LINUX DO');
        expect(screen.dialog().labels()).toEqual([]);

        await screen.dialog().click('确定');

        expect(backend.last(UNBIND).params).toEqual({ id: '12' });
        expect(backend.last(UNBIND).body ?? {}).not.toHaveProperty('currentPassword');
      });

      it('解绑期间不能重复提交，网络中断后可以再次解绑', async () => {
        const screen = await openPage('账号关联');
        await unbind(screen, 'LINUX DO');

        await expectSavesOnce(screen.dialog(), UNBIND);
      });

      it('失败后保留对话框；取消后再次打开时不保留密码', async () => {
        backend.on(UNBIND, fail('当前密码错误'));
        const screen = await openPage('账号关联');
        await unbind(screen, 'GitHub');
        await screen.dialog().fill({ 当前密码: 'wrong' });
        await screen.dialog().click('确定');
        expect(messages()).toEqual(['当前密码错误']);
        expect(screen.dialog().isDisabled('确定')).toBe(false);
        await screen.dialog().click('取消');
        expect(screen.hasDialog()).toBe(false);

        await unbind(screen, 'GitHub');

        expect(screen.dialog().field('当前密码').value()).toBe('');
        await screen.dialog().close();
        expect(screen.hasDialog()).toBe(false);
      });
    });
  });

  describe('头像', () => {
    const AVATAR = 'POST /system/user/profile/avatar';
    const drawn: string[] = [];
    let blob: Blob | null;
    beforeEach(() => {
      drawn.length = 0;
      cropping.ready = true;
      let source: LoadedImage;
      blob = new Blob(['裁剪结果'], { type: 'image/png' });
      vi.stubGlobal('Image', LoadedImage);
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
        () =>
          ({
            translate: (x: number, y: number) => void drawn.push(`移动 ${Math.round(x)},${Math.round(y)}`),
            rotate: (angle: number) => void drawn.push(`旋转 ${Math.round((angle * 180) / Math.PI)}`),
            drawImage(image: LoadedImage) {
              source = image;
              drawn.push('画出图片');
            },
            getImageData(...area: number[]) {
              // 与浏览器一致：没有声明跨域读取的外部图片，不能取出像素
              if (source.url.startsWith('https:') && source.attributes.crossOrigin !== 'anonymous') throw new Error('SecurityError');
              drawn.push(`截取 ${area}`);
              return '选定区域';
            },
            putImageData: (area: string) => void drawn.push(`放入${area}`)
          }) as never
      );
      vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, done) {
        drawn.push(`输出 ${this.width}x${this.height}`);
        done(blob);
      });
    });
    const openCropper = async () => {
      const screen = await openPage();
      await screen.click('点击上传头像');
      return { screen, dialog: screen.dialog() };
    };
    const image = (type = 'image/png') => new File(['x'], '照片.png', { type });
    const cropper = () => document.querySelector('.cropper')!;
    const shownAvatar = (screen: Screen) => screen.find('.user-avatar-head img')?.getAttribute('src');

    it('选择图片、调整并上传裁剪结果，立即更新头像', async () => {
      serveAvatar('/avatar/old.png');
      backend.on(AVATAR, () => {
        backend.on('GET /system/user/profile', ok({ user: { ...user, avatar: '/avatar/new.png' }, roleGroup: '', postGroup: '' }));
        return ok({ imgUrl: '/avatar/new.png' });
      });
      const { screen, dialog } = await openCropper();
      expect(dialog.title).toBe('修改头像');
      await dialog.chooseFile(image());
      await vi.waitFor(() => expect(cropper().getAttribute('data-image')).toMatch(/^data:image\/png/));
      expect(cropper().textContent).toBe('缩放 1 旋转 0');

      for (const name of ['放大', '放大', '缩小', '向右旋转', '向右旋转', '向左旋转']) await dialog.click(name);
      expect(cropper().textContent).toBe('缩放 1.2 旋转 90');
      drawn.length = 0;
      await dialog.click('提交');

      // 400×300 的图片绕中心转 90 度后占 300×400
      expect(drawn).toEqual(['移动 150,200', '旋转 90', '移动 -200,-150', '画出图片', '截取 10,20,120,120', '放入选定区域', '输出 120x120']);
      const file = backend.last(AVATAR).body.get('avatarfile') as File;
      expect([file.name, await file.text()]).toEqual(['照片.png', '裁剪结果']);
      expect(messages()).toEqual(['修改成功']);
      expect(useUserStore.getState().avatar).toBe('/avatar/new.png');
      expect(screen.hasDialog()).toBe(false);
      expect(shownAvatar(screen)).toBe('/avatar/new.png');
    });

    it('可以在图片上拖动、缩放和旋转；换一张图片后从头开始', async () => {
      serveAvatar('/avatar/old.png');
      const { dialog } = await openCropper();
      const state = () => [cropper().getAttribute('data-position'), cropper().textContent];
      for (const type of ['mousedown', 'wheel', 'touchmove']) cropper().dispatchEvent(new Event(type, { bubbles: true }));
      await settle();
      expect(state()).toEqual(['30,40', '缩放 2 旋转 45']);

      await dialog.chooseFile(image());

      await vi.waitFor(() => expect(cropper().getAttribute('data-image')).toMatch(/^data:/));
      expect(state()).toEqual(['0,0', '缩放 1 旋转 0']);
    });

    it('上传期间不能重复提交，网络中断后可以重试', async () => {
      serveAvatar('/avatar/old.png');
      const { dialog } = await openCropper();

      await expectSavesOnce(dialog, AVATAR, '提交');
    });

    it('可以用回车键打开，其他按键不响应', async () => {
      const screen = await openPage();
      const press = async (key: string) => {
        screen.find('.user-avatar-head').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        await settle();
      };

      await press('a');
      expect(screen.hasDialog()).toBe(false);
      await press('Enter');
      expect(screen.dialog().title).toBe('修改头像');
    });

    it('连续调整时只显示最后一次的预览', async () => {
      const pending: (() => void)[] = [];
      vi.stubGlobal(
        'Image',
        class extends LoadedImage {
          set src(_url: string) {
            pending.push(() => this.dispatchEvent(new Event('load')));
          }
        }
      );
      const created = vi.spyOn(URL, 'createObjectURL');
      serveAvatar('/avatar/old.png');
      const { dialog } = await openCropper();
      await dialog.click('向右旋转');
      expect(pending.length).toBeGreaterThan(1);

      pending.reverse().forEach((load) => load());
      await settle();

      expect(created).toHaveBeenCalledTimes(1);
      expect(dialog.find('img[alt="avatar preview"]').getAttribute('src')).toBe(created.mock.results[0].value);
    });

    it('存放在其他域名的头像也可以裁剪；重新打开后不沿用上次选择的文件名', async () => {
      serveAvatar('https://cdn.example.com/old.png');
      backend.on(AVATAR, ok({ imgUrl: '/avatar/new.png' }));
      const first = await openCropper();
      await first.dialog.chooseFile(image());
      await vi.waitFor(() => expect(cropper().getAttribute('data-image')).toMatch(/^data:/));
      await first.dialog.close();

      await first.screen.click('点击上传头像');
      await first.screen.dialog().click('提交');

      expect(messages()).toEqual(['修改成功']);
      expect((backend.last(AVATAR).body.get('avatarfile') as File).name).toBe('avatar.png');
    });

    it('换一张图片后，确定裁剪区域之前不能提交，也不再显示上一张的预览', async () => {
      serveAvatar('/avatar/old.png');
      const { dialog } = await openCropper();
      expect(dialog.isDisabled('提交')).toBe(false);

      cropping.ready = false;
      await dialog.chooseFile(image());

      await vi.waitFor(() => expect(cropper().getAttribute('data-image')).toMatch(/^data:/));
      expect(dialog.isDisabled('提交')).toBe(true);
      expect(dialog.find('img[alt="avatar preview"]').getAttribute('src')).toMatch(/^data:/);
    });

    it('关闭后释放预览图片占用的内存', async () => {
      const created = vi.spyOn(URL, 'createObjectURL');
      const released = vi.spyOn(URL, 'revokeObjectURL');
      serveAvatar('/avatar/old.png');
      const { dialog } = await openCropper();
      await dialog.click('向右旋转');
      const previews = created.mock.results.map((result) => result.value);
      expect(previews.length).toBeGreaterThan(1);

      await dialog.close();

      expect(released.mock.calls.flat()).toEqual(expect.arrayContaining(previews));
    });

    it('缩放在 1 到 3 倍之间', async () => {
      serveAvatar('/avatar/old.png');
      const { dialog } = await openCropper();

      await dialog.click('缩小');
      expect(cropper().textContent).toContain('缩放 1 ');
      for (let count = 0; count < 12; count++) await dialog.click('放大');

      expect(cropper().textContent).toContain('缩放 3 ');
    });

    it('显示裁剪预览；不是图片的文件不能选择', async () => {
      serveAvatar('/avatar/old.png');
      const { dialog } = await openCropper();
      expect(dialog.find('img[alt="avatar preview"]').getAttribute('src')).toMatch(/^blob:/);

      await dialog.chooseFile(image('application/pdf'));

      expect(messages()).toEqual(['文件格式错误，请上传图片类型,如：JPG，PNG后缀的文件。']);
      expect(cropper().getAttribute('data-image')).toBe('/avatar/old.png');
    });

    it('没有头像时必须先选择图片；在个人中心直接选择图片会打开裁剪', async () => {
      const { screen, dialog } = await openCropper();
      expect(dialog.isDisabled('提交')).toBe(true);
      expect(dialog.find('img[alt="avatar preview"]')).toBeUndefined();
      await dialog.close();

      await screen.chooseFile(image());

      await vi.waitFor(() => expect(cropper().getAttribute('data-image')).toMatch(/^data:/));
      expect(screen.dialog().isDisabled('提交')).toBe(false);
    });

    it('关闭时放弃已选择的图片', async () => {
      serveAvatar('/avatar/old.png');
      const { screen, dialog } = await openCropper();
      await dialog.chooseFile(image());
      await vi.waitFor(() => expect(cropper().getAttribute('data-image')).toMatch(/^data:/));
      await dialog.close();
      expect(screen.hasDialog()).toBe(false);
      expect(shownAvatar(screen)).toBe('/avatar/old.png');

      await screen.click('点击上传头像');

      expect(cropper().getAttribute('data-image')).toBe('/avatar/old.png');
      expect(backend.calls()).toEqual([]);
    });

    it.each([
      [fail('头像上传失败，请联系管理员'), '头像上传失败，请联系管理员'],
      [ok(), '头像上传响应 data 必须是对象'],
      [ok({ imgUrl: ' ' }), '头像上传响应 data.imgUrl 不能为空'],
      [ok({ imgUrl: 1 }), '头像上传响应 data.imgUrl 必须是字符串']
    ])('上传失败时只提示一次，头像不变 %#', async (reply, message) => {
      serveAvatar('/avatar/old.png');
      backend.on(AVATAR, reply);
      const { screen, dialog } = await openCropper();

      await dialog.click('提交');

      expect(messages()).toEqual([message]);
      expect(shownAvatar(screen)).toBe('/avatar/old.png');
      expect(screen.hasDialog()).toBe(true);
    });

    it('图片无法读取或裁剪时说明原因，不上传', async () => {
      serveAvatar('/avatar/old.png');
      const { dialog } = await openCropper();
      blob = null;
      await dialog.click('提交');
      expect(messages()).toEqual(['图片裁剪失败，请重新选择图片']);
      expect(backend.calls()).toEqual([]);

      await dialog.close();
      serveAvatar('/avatar/broken.png');
      const broken = await openCropper();
      await broken.dialog.click('提交');

      expect(messages()).toEqual(['图片读取失败，请重新选择图片']);
    });
  });
});
