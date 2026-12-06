const messages = {
 title:['Notifications','Уведомления','通知'], work:['👾 YOUR WORK','👾 ВАША РАБОТА','👾 您的工作'],
 close:['Close notifications','Закрыть уведомления','关闭通知'], filters:['Filter notifications','Фильтр уведомлений','筛选通知'],
 unread:['Unread','Непрочитанные','未读'], action:['Needs you','Нужны вы','待您处理'], all:['All','Все','全部'],
 loading:['Loading your updates…','Загружаем обновления…','正在加载更新…'], more:['Load earlier','Загрузить предыдущие','加载更早通知'], refresh:['Refresh','Обновить','刷新'],
 activity:['Workspace activity ↗','Активность рабочего пространства ↗','工作区动态 ↗'], updates:['updates','обновлений','条更新'],
 open:['Open ↗','Открыть ↗','打开 ↗'], read:['Mark read','Отметить прочитанным','标为已读'], read30:['Mark 30 read','Отметить 30 прочитанными','将 30 条标为已读'],
 marked:['Marked as read.','Отмечено как прочитанное.','已标为已读。'], readError:['Could not mark this update as read. Try again.','Не удалось отметить прочитанным. Повторите попытку.','无法标为已读，请重试。'],
 refreshing:['Refreshing…','Обновляем…','正在刷新…'], signIn:['Sign in again to see your notifications.','Войдите снова, чтобы увидеть уведомления.','请重新登录以查看通知。'],
 unreadLabel:['Notifications, {n} unread','Уведомления: непрочитанных — {n}','通知，{n} 条未读'], allRead:['Notifications, all read','Уведомления: всё прочитано','通知，全部已读'],
 newActivity:['New activity in your work.','Новая активность в вашей работе.','您的工作有新动态。'],
 counts:['{n} unread · {a} need your attention','Непрочитанных: {n} · требуют внимания: {a}','{n} 条未读 · {a} 条待处理'],
 noAction:['Nothing needs your attention.','Нет задач, требующих внимания.','暂无待处理事项。'], caughtUp:['You’re all caught up.','Все обновления прочитаны.','所有更新均已阅读。'],
 empty:['No notifications yet. Your work updates will appear here.','Пока нет уведомлений. Обновления вашей работы появятся здесь.','暂无通知，您的工作更新将显示在这里。'],
 unavailable:['Notifications, refresh unavailable','Уведомления: обновление недоступно','通知，暂时无法刷新'],
 refreshError:['Could not refresh. Your saved updates are still here. Try Refresh.','Не удалось обновить. Сохранённые уведомления на месте. Нажмите «Обновить».','无法刷新，已保存的更新仍在此处。请点击刷新。'],
} as const;
export function notificationCopy(locale:string='en') {
 const index=locale==='ru'?1:locale==='zh-CN'?2:0;
 return Object.fromEntries(Object.entries(messages).map(([key,values])=>[key,values[index]])) as Record<keyof typeof messages,string>;
}
