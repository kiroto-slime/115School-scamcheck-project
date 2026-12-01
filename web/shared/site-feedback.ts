export const featureLabels = {
  check: '防詐查核',
  history: '查核紀錄',
  research: '研究測驗',
  products: '產品與需求',
  chat: '對話',
  games: '小遊戲',
  other: '其他',
} as const

export type FeedbackFeature = keyof typeof featureLabels
