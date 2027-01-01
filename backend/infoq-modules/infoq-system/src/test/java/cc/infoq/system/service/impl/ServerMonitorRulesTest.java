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
}
