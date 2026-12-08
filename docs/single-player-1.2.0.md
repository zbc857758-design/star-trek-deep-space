# P1 单人版 · 1.2.0
# P1 single-player · 1.2.0

单人自由探索无需账号，也无需先领取委托。打开银河总览，选择当前可达的未到访星区，确认航线后出发；到访不代表已完成测绘。委托可在舰桥面板查看并自行领取，领完不自动改航向。普通数据可从舰上交付，人员和货物仍需送达目的地。

Free Exploration needs no account or assignment. Select a reachable unvisited sector in the galaxy overview, then confirm the plotted course. Visiting a sector does not survey it. Assignments are optional; accepting one does not change the course. Data can be submitted from the bridge; physical cargo and passengers must still be delivered.

- 自动曲速可绕开挡路天体；清除航线后可手动曲速。同航向相交的行星级天体按实际地形预留约 500 公里退出距离。
- Esc 打开暂停；选择「返回主菜单」并确认。F10 恢复 1×，F11 切换全屏；设置内可放大界面和重看大副教程。
- 岩质行星表面程序化生成；高速掠过保留低成本外观，不加载详细地形。轨道、文明和天气仅覆盖已接入的区域与类型。
- 没有开放公网多人、任意坐标跨星区直飞、或全银河命名同步。独立联机客户端另行维护。

- Automatic warp routes around blockers. Clear the route to use manual warp; it disengages about 500 km above obstructing planet-scale terrain.
- Esc opens Pause; choose Return to Main Menu and confirm. F10 resets to 1×, F11 toggles fullscreen. Display scale and the First Officer tutorial are available through Pause.
- Rocky-planet surfaces are procedural. Fast flybys use a cheaper distant surface and do not stream detailed terrain.
- Public multiplayer, travel to arbitrary interstellar coordinates and shared naming are outside this release.

便携包必须完整解压到新的可写文件夹；从该文件夹运行 `Enterprise-D Flight.exe`。保留旧目录和 `PortableData` 作为备份。源码 ZIP 不是可执行便携包。

Extract the whole portable ZIP to a new writable directory and run `Enterprise-D Flight.exe`. Back up the old directory and `PortableData`. GitHub's source ZIP is not the playable package.

## 无舰模便携版 / No bundled models

本版不附舰模、原贴图或原音效。全新空目录可直接启动「单人自由探索」，以无舰体视角驾驶。需要显示舰体时，从开始界面的「制作新飞船」导入自己有权使用的模型，再在场景编辑器部署；需要实体船坞的玩法须先部署兼容对象。

This package includes no ship meshes, legacy textures, or legacy sounds. Free Exploration can start from a clean installation in model-free view. Import and deploy your own authorized models if wanted. Docking requires compatible deployed objects.
