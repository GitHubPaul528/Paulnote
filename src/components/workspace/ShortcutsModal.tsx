import { DESKTOP_INSTALL_LINES, LOCAL_DATA_NOTE } from './WelcomeBanner';
import { WorkspaceDialog } from './WorkspaceCanvas';

const groups = [
  {
    title: '画布导航',
    items: [
      { keys: '左键拖拽空白', label: '框选多张卡片（Shift 加选）' },
      { keys: 'Space + 左键', label: '按住拖动画布' },
      { keys: '⌘ / Ctrl + 滚轮', label: '以指针为中心缩放' },
      { keys: 'Shift + 1', label: '适配当前画布' },
    ],
  },
  {
    title: '卡片与编辑',
    items: [
      { keys: '双击空白', label: '新建笔记' },
      { keys: '⌘Z / Ctrl+Z', label: '撤销' },
      { keys: '⌘⇧Z / Ctrl+Shift+Z', label: '重做' },
      { keys: '⌘D / Ctrl+D', label: '创建卡片或分栏副本' },
      { keys: '⌘A / Ctrl+A', label: '全选当前看板卡片' },
      { keys: '双击图片', label: '全屏看图' },
      { keys: '选中连线', label: '拖动三个控制点' },
      { keys: 'Delete / Backspace', label: '删除所选卡片或连线' },
    ],
  },
  {
    title: '效率操作',
    items: [
      { keys: '⌘K / Ctrl+K', label: '全局搜索' },
      { keys: '⌘C / Ctrl+C', label: '复制卡片或分栏' },
      { keys: '⌘V / Ctrl+V', label: '粘贴到当前画面' },
    ],
  },
] as const;

export function ShortcutsModal({ onClose }: { onClose: () => void }) {
  return <WorkspaceDialog title="快捷键" onClose={onClose}>
    <div tabIndex={-1} data-dialog-focus className="flex flex-col gap-5 outline-none">
      {groups.map(group => <section key={group.title}>
        <h3 className="mb-1 text-xs text-(--text-muted)">{group.title}</h3>
        <dl>
          {group.items.map(item => <div key={item.keys} className="flex items-baseline justify-between gap-4 border-b border-(--border-chrome) py-2 last:border-b-0">
            <dt className="text-sm text-(--text-primary)">{item.label}</dt>
            <dd className="shrink-0 text-xs whitespace-nowrap text-(--text-secondary) tabular-nums">{item.keys}</dd>
          </div>)}
        </dl>
      </section>)}
      <section className="border-t border-(--border-chrome) pt-4">
        <h3 className="mb-2 text-xs text-(--text-muted)">安装到桌面与本地数据说明</h3>
        <div className="flex flex-col gap-2 text-[13.5px] leading-[1.55] text-(--text-secondary)">
          {DESKTOP_INSTALL_LINES.map(line => <p key={line}>{line}</p>)}
          <p>{LOCAL_DATA_NOTE}</p>
        </div>
      </section>
    </div>
  </WorkspaceDialog>;
}
