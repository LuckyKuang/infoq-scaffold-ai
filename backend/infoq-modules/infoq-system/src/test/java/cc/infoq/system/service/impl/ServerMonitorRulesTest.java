package cc.infoq.system.service.impl;

import cc.infoq.common.exception.ServiceException;
import cc.infoq.system.domain.vo.ServerMonitorVo;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.mockito.MockedConstruction;
import org.mockito.Mockito;
import oshi.SystemInfo;
import oshi.software.os.OSFileStore;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

/** 服务器监控的边界：刚启动或没有数据时显示 0，读不到硬件信息时明确报错。 */
@Tag("dev")
class ServerMonitorRulesTest {

    private static OSFileStore disk(long total, long free) {
        OSFileStore disk = Mockito.mock(OSFileStore.class);
        Mockito.when(disk.getTotalSpace()).thenReturn(total);
        Mockito.when(disk.getUsableSpace()).thenReturn(free);
        return disk;
    }

    @Test
    @DisplayName("figures: no activity or capacity means zero, and sizes use the closest unit")
    void boundaries() {
        try (MockedConstruction<SystemInfo> system = Mockito.mockConstruction(SystemInfo.class, Mockito.withSettings().defaultAnswer(Mockito.RETURNS_DEEP_STUBS), (info, context) -> {
            Mockito.when(info.getHardware().getProcessor().getSystemCpuLoadTicks()).thenReturn(new long[8]);
            List<OSFileStore> disks = List.of(disk(0, 0), disk(1023, 1023), disk(1024, 0), disk(200 * 1024, 0), disk(1024 * 1024, 0), disk(200L << 20, 0), disk(3L << 30, 3L << 29));
            Mockito.when(info.getOperatingSystem().getFileSystem().getFileStores()).thenReturn(disks);
        })) {
            ServerMonitorVo figures = new ServerMonitorServiceImpl().getMonitorInfo();
            assertEquals(0D, figures.getCpu().getUsed());
            assertEquals(0D, figures.getMem().getUsage());
            assertEquals(List.of("0 B", "1023 B", "1.0 KB", "200 KB", "1.0 MB", "200 MB", "3.0 GB"), figures.getSysFiles().stream().map(ServerMonitorVo.SysFile::getTotal).toList());
            assertEquals(List.of(0D, 0D, 100D, 100D, 100D, 100D, 50D), figures.getSysFiles().stream().map(ServerMonitorVo.SysFile::getUsage).toList());
        }
    }

    @Test
    @DisplayName("figures: unreadable hardware should be reported, not shown as healthy")
    void unreadable() {
        try (MockedConstruction<SystemInfo> system = Mockito.mockConstruction(SystemInfo.class, (info, context) ->
            Mockito.when(info.getHardware()).thenThrow(new IllegalStateException("denied")))) {
            ServiceException failure = assertThrows(ServiceException.class, () -> new ServerMonitorServiceImpl().getMonitorInfo());
            assertEquals("server monitor collection failed: denied", failure.getMessage());
        }
    }

    @Test
    @DisplayName("figures: processor, memory and disks should follow the measured numbers")
    void measured() {
        long gb = 1L << 30;
        try (MockedConstruction<SystemInfo> system = Mockito.mockConstruction(SystemInfo.class, Mockito.withSettings().defaultAnswer(Mockito.RETURNS_DEEP_STUBS), (info, context) -> {
            // user, nice, system, idle, iowait, irq, softirq, steal
            Mockito.when(info.getHardware().getProcessor().getSystemCpuLoadTicks())
                .thenReturn(new long[]{10, 20, 30, 40, 50, 60, 70, 80}, new long[]{30, 30, 45, 70, 55, 66, 74, 90});
            Mockito.when(info.getHardware().getProcessor().getLogicalProcessorCount()).thenReturn(8);
            Mockito.when(info.getHardware().getMemory().getTotal()).thenReturn(16 * gb);
            Mockito.when(info.getHardware().getMemory().getAvailable()).thenReturn(4 * gb);
            OSFileStore data = disk(100L << 20, 25L << 20);
            Mockito.when(data.getMount()).thenReturn("/data");
            Mockito.when(data.getType()).thenReturn("ext4");
            Mockito.when(data.getName()).thenReturn("disk1");
            List<OSFileStore> disks = List.of(data, disk(gb, 0), disk(100 * 1024, 0));
            Mockito.when(info.getOperatingSystem().getFileSystem().getFileStores()).thenReturn(disks);
        })) {
            ServerMonitorVo figures = new ServerMonitorServiceImpl().getMonitorInfo();
            ServerMonitorVo.Cpu cpu = figures.getCpu();
            assertEquals(List.of(30D, 25D, 5D, 30D), List.of(cpu.getUsed(), cpu.getSys(), cpu.getWait(), cpu.getFree()));
            assertEquals(8, cpu.getCpuNum());
            ServerMonitorVo.Mem mem = figures.getMem();
            assertEquals(List.of(16D, 12D, 4D, 75D), List.of(mem.getTotal(), mem.getUsed(), mem.getFree(), mem.getUsage()));
            ServerMonitorVo.SysFile data = figures.getSysFiles().getFirst();
            assertEquals(List.of("/data", "ext4", "disk1"), List.of(data.getDirName(), data.getSysTypeName(), data.getTypeName()));
            assertEquals(List.of("100.0 MB", "25.0 MB", "75.0 MB"), List.of(data.getTotal(), data.getFree(), data.getUsed()));
            assertEquals(75D, data.getUsage());
            assertEquals(List.of("1.0 GB", "100.0 KB"), figures.getSysFiles().stream().skip(1).map(ServerMonitorVo.SysFile::getTotal).toList());
        }
    }
}
