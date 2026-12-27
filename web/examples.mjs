export const seeds = {
  sleep: {
    title: '睡眠规律性与学业表现',
    source: 'sleep',
    number: 1,
    draft: '在这组本科生中，作息越规律，平均绩点往往越高[1]。\n因此，固定睡觉和起床时间能提高学生的绩点[1]。',
    preview: 65,
  },
  mixed: {
    title: '睡眠规律性与学业表现',
    source: 'sleep',
    number: 1,
    draft: '在报告绩点的 59 名学生中，睡眠规律性与绩点呈正相关（r = 0.37），说明固定作息就能提高成绩[1]。',
    preview: 65,
  },
  materials: {
    title: '不同设备上的训练耗时',
    source: 'materials',
    number: 1,
    draft:
      '在 HEA 体系的 FP64 训练测试中，se_atten 在 A100 上的单步耗时为 11.7 ms，低于 se_e2_a 的 30.5 ms[1]。\n换到 EPYC 处理器后，se_atten 依然比 se_e2_a 更快[1]。',
    preview: 159,
  },
};
