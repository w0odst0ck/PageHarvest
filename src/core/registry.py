"""
平台适配器注册表
以装饰器方式注册平台，运行时按名称获取适配器实例。

自动发现：首次 get_platform() 调用时扫描 platforms/ 包，
导入所有适配器模块使 @register 装饰器生效。
"""

import logging
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from platforms.base import PlatformAdapter

logger = logging.getLogger(__name__)

_registry: dict[str, type['PlatformAdapter']] = {}
_discovered = False


def _discover_platforms():
    """自动扫描 platforms/ 包，导入所有子模块使装饰器生效"""
    global _discovered
    if _discovered:
        return

    try:
        import importlib
        import pkgutil
        import platforms as pkg

        for _finder, modname, _ispkg in pkgutil.walk_packages(
            pkg.__path__, pkg.__name__ + ".",
        ):
            if modname.endswith(".adapter") or modname.endswith(".base"):
                try:
                    importlib.import_module(modname)
                except Exception as exc:
                    logger.debug("平台模块导入失败 %s: %s", modname, exc)
    except ImportError:
        logger.warning("platforms 包不可用，平台自动发现跳过")

    _discovered = True


def register(name: str):
    """装饰器：将适配器类注册到注册表"""
    def decorator(cls):
        _registry[name] = cls
        return cls
    return decorator


def get_platform(name: str) -> 'PlatformAdapter':
    """工厂方法：按平台名称获取适配器实例"""
    _discover_platforms()  # 首次调用时自动发现

    if name not in _registry:
        available = ', '.join(_registry.keys())
        raise KeyError(
            f"未知平台: '{name}'。已注册平台: [{available}]"
        )
    return _registry[name]()


def list_platforms() -> list[str]:
    """返回所有已注册的平台名称列表"""
    _discover_platforms()
    return list(_registry.keys())


def get_registry():
    """返回原始注册表（用于内省）"""
    _discover_platforms()
    return dict(_registry)
