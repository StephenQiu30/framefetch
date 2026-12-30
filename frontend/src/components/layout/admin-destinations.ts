import {
  ChartLineUpIcon,
  HardDrivesIcon,
  ListBulletsIcon,
  PulseIcon,
  RobotIcon,
  StackIcon,
  UsersThreeIcon,
} from '@phosphor-icons/react';

export const adminDestinations = [
  {
    labelKey: 'chrome.providers',
    href: '/providers',
    keywords: '平台状态 来源 provider status',
    icon: PulseIcon,
  },
  {
    labelKey: 'chrome.operationLogs',
    href: '/admin/operation-logs',
    keywords: '系统操作日志 管理员 日志 operation logs',
    icon: ListBulletsIcon,
  },
  {
    labelKey: 'chrome.aiProviders',
    href: '/admin/ai-providers',
    keywords: 'AI 服务 管理员 模型 ai providers',
    icon: RobotIcon,
  },
  {
    labelKey: 'chrome.analytics',
    href: '/admin/analytics',
    keywords: '使用统计 管理员 统计 usage analytics',
    icon: ChartLineUpIcon,
  },
  {
    labelKey: 'chrome.files',
    href: '/admin/files',
    keywords: '文件管理 管理员 存储 files storage',
    icon: HardDrivesIcon,
  },
  {
    labelKey: 'chrome.catalog',
    href: '/admin/providers',
    keywords: '平台目录 管理员 平台 provider catalog',
    icon: StackIcon,
  },
  {
    labelKey: 'chrome.users',
    href: '/admin/users',
    keywords: '用户管理 管理员 用户 users',
    icon: UsersThreeIcon,
  },
] as const;
