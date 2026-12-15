import { Keyboard } from 'lucide-react';
import { DESKTOP_INSTALL_LINES, LOCAL_DATA_NOTE } from './WelcomeBanner';
import { WorkspaceDialog } from './WorkspaceCanvas';

const groups = [
  {
    title: '画布导航',
    items: [
      { keys: '左键拖拽空白', label: '框选或平移（底部切换，Shift 加选）' },
      { keys: 'Space + 左键', label: '临时切换框选与平移' },
      { keys: '⌘ / Ctrl + 滚轮', label: '以指针为中心缩放' },
      { keys: 'Shift + 1', label: '适配当前画布' },
    ],
  },
  {
    title: '卡片与编辑',
    items: [
      { keys: 'Enter / F2', label: '编辑或打开选中卡片' },
      { keys: '双击空白', label: '新建笔记' },
      { keys: '⌘Z / Ctrl+Z', label: '撤销' },
      { keys: '⌘⇧Z / Ctrl+Shift+Z', label: '重做' },
      { keys: '⌘D / Ctrl+D', label: '创建卡片或分栏副本' },
      { keys: '⌘A / Ctrl+A', label: '全选当前看板卡片' },
      { keys: '双击图片', label: '全屏看图' },
      { keys: '拖到空白处', label: '从卡片的连接箭头新建并连接' },
      { keys: '选中连线', label: '拖端点按格吸附，拖中点调弧度' },
      { keys: 'Delete / Backspace', label: '删除所选卡片或连线' },
    ],
  },
  {
    title: '效率操作',
    items: [
      { keys: '⌘K / Ctrl+K', label: '全局搜索' },
      { keys: '⌘C / Ctrl+C', label: '复制卡片或分栏' },
      { keys: '⌘V / Ctrl+V', label: '粘贴到当前画面' },
      { keys: '⌘⇧V / Ctrl+Shift+V', label: '粘贴为纯文本' },
    ],
  },
] as const;

export function ShortcutsModal({ onClose }: { onClose: () => void }) {
  return <WorkspaceDialog title="快捷键" icon={Keyboard} onClose={onClose}>
    <div tabIndex={-1} data-dialog-focus className="flex flex-col gap-5 outline-none">
      {groups.map(group => <section key={group.title}>
        <h3 className="mb-2 text-ui font-semibold">{group.title}</h3>
        <dl>
          {group.items.map(item => <div key={item.keys} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-(--radius-control) py-1.5">
            <dt className="text-ui text-(--text-secondary)">{item.label}</dt>
            <dd aria-label={item.keys} className="flex items-center gap-2 text-meta tabular-nums">
              {(item.keys.includes('滚轮') ? [item.keys] : item.keys.split(' / ')).map(key => <kbd key={key} className="rounded-md border border-(--border-chrome) bg-(--bg-column-slot) px-1.5 py-0.5 font-sans">{key}</kbd>)}
            </dd>
          </div>)}
        </dl>
      </section>)}
      <details className="border-t border-(--border-chrome) pt-4">
        <summary className="cursor-pointer text-ui font-medium">安装到桌面与本地数据说明</summary>
        <div className="mt-3 flex flex-col gap-2 text-body text-(--text-secondary)">
          {DESKTOP_INSTALL_LINES.map(line => <p key={line}>{line}</p>)}
          <p>{LOCAL_DATA_NOTE}</p>
        </div>
      </details>
    </div>
  </WorkspaceDialog>;
}
