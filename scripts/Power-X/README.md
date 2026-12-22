# Power-X

Power-X 是一个面向 Scripting 的设备电源与传感器监控脚本，可实时显示：

- USB-C 与无线输入功率
- 电池电流、电压、功率和温度
- PMU、NAND 与充电芯片温度
- CPU 最高温度和系统 CPU 使用率
- 网络累计流量与实时上下行速度
- 最近采样数据的实时曲线与画中画显示

## 兼容性

仅支持 Scripting TF 测试版 3.3.0 (78)+。当前正式版可能没有脚本所需的运行时权限。

## 权限

脚本使用以下 Scripting 权限：

- `cRuntime`：调用系统 C 接口读取网络统计和 CPU 数据
- `objcRuntime`：通过 FFI 访问 IOHID 与系统对象
- `fileSystem`：保存刷新间隔、PiP 和图表设置

脚本不会执行 shell、Python 或云端数据操作。

## 安装

[点击安装 Power-X](https://scripting.fun/import_scripts?urls=%5B%22https%3A%2F%2Fgithub.com%2FKeywos%2FScripting%2Ftree%2Fmain%2FPower-X%22%5D)

## 注意事项

- HID 传感器按设定刷新频率持续采样，不会为了降低负载而隔次跳过扫描。
- CPU 和网络统计会复用最近一次有效结果，以减少额外系统调用。
- 传感器名称和数据格式依赖系统版本及设备型号，部分设备可能显示为“—”。
