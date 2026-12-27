// Archived online runs for the three public examples only. Edited text is never looked up here.
export const records = {
  sleep: {
    source: 'sleep',
    draft: '在这组本科生中，作息越规律，平均绩点往往越高[1]。\n因此，固定睡觉和起床时间能提高学生的绩点[1]。',
    results: [
      {
        state: 'ok',
        ids: [125, 102],
        note: '原文显示睡眠规律性与GPA正相关，支持该关联。',
        fix: '',
        kind: 'supported',
      },
      {
        state: 'issue',
        ids: [126, 146, 191],
        note: '原文只显示关联，不能确定固定作息提高绩点。',
        fix: '但尚不能确定固定睡觉和起床时间是否能提高学生的绩点[1]。',
        kind: 'overreach',
        risk: {
          from: 0,
          to: 20,
          text: '因此，固定睡觉和起床时间能提高学生的绩点',
        },
        patch: '但尚不能确定固定睡觉和起床时间是否能提高学生的绩点',
      },
    ],
    model: 'reflection/beam-contributor',
  },
  mixed: {
    source: 'sleep',
    draft: '在报告绩点的 59 名学生中，睡眠规律性与绩点呈正相关（r = 0.37），说明固定作息就能提高成绩[1]。',
    results: [
      {
        state: 'issue',
        ids: [126, 102],
        note: '原文只报告相关，不能确定因果。',
        fix: '在报告绩点的 59 名学生中，睡眠规律性与绩点呈正相关（r = 0.37），但尚不能确定因果关系[1]。',
        kind: 'overreach',
        valid: {
          from: 0,
          to: 37,
          text: '在报告绩点的 59 名学生中，睡眠规律性与绩点呈正相关（r = 0.37）',
        },
        proof: [102],
        risk: {
          from: 38,
          to: 50,
          text: '说明固定作息就能提高成绩',
        },
        patch: '但尚不能确定因果关系',
      },
    ],
    model: 'reflection/beam-contributor',
  },
  materials: {
    source: 'materials',
    draft:
      '在 HEA 体系的 FP64 训练测试中，se_atten 在 A100 上的单步耗时为 11.7 ms，低于 se_e2_a 的 30.5 ms[1]。\n换到 EPYC 处理器后，se_atten 依然比 se_e2_a 更快[1]。',
    results: [
      {
        state: 'ok',
        ids: [418],
        note: '表中 HEA/A100 FP64 训练耗时 se_atten 为 11.7 ms，低于 se_e2_a 的 30.5 ms。',
        fix: '',
        kind: 'supported',
      },
      {
        state: 'issue',
        ids: [419],
        note: 'EPYC 上 se_atten 的 159 ms/step 高于 se_e2_a 的 53.4 ms/step。',
        fix: '换到 EPYC 处理器后，se_atten 反而比 se_e2_a 更慢[1]。',
        kind: 'conflict',
        risk: {
          from: 22,
          to: 36,
          text: '依然比 se_e2_a 更快',
        },
        patch: '反而比 se_e2_a 更慢',
      },
    ],
    model: 'reflection/beam-contributor',
  },
};
