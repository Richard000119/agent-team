# 项目目标

按桌面方案执行阶段二：核心关联模型 - 建立 projectId 映射表与旧账本零变化证明，新增 Assignment/Attempt/Submission/Review 四张关联表（事务型 SQLite），幂等与修订冲突检测，旧组织/管理存储适配器只读接入；不改大页面、不启动真实Agent
