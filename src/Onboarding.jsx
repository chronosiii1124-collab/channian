import { motion } from 'framer-motion';
import { Compass } from 'lucide-react';

const BASE = import.meta.env.BASE_URL;

const GESTURES = [
  { image: 'gesture-1.png', title: '单指滑动', text: '拖动地图' },
  { image: 'gesture-2.png', title: '双指滑动', text: '拖动地图' },
  { image: 'gesture-3.png', title: '单指点击', text: '放大到省份' },
  { image: 'gesture-4.png', title: '双指开合', text: '放大/缩小' },
  { image: 'gesture-5.png', title: '点击空白处', text: '隐藏部分界面' },
  { image: 'gesture-6.png', title: '点击归位按钮', text: '回到模型初始状态' },
];

export default function Onboarding({ onDone }) {
  return (
    <div className="gesture-guide">
      <motion.div
        className="gesture-inner"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.35 }}
      >
        <div className="gesture-heading">
          <Compass size={22} strokeWidth={1.6} />
          <h1>浏览模式操作说明</h1>
        </div>

        <div className="gesture-list">
          {GESTURES.map((item) => (
            <div className="gesture-row" key={item.title}>
              <img className="gesture-hand" src={`${BASE}gestures/${item.image}`} alt="" />
              <div className="gesture-copy">
                <strong>{item.title}</strong>
                <span>{item.text}</span>
              </div>
            </div>
          ))}
        </div>

        <button className="gesture-done" onClick={onDone}>知道了</button>
      </motion.div>
    </div>
  );
}
