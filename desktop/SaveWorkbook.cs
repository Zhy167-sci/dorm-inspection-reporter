using System;
using System.IO;

internal static class SaveWorkbook
{
    internal static void Write(string target, byte[] bytes, bool replace)
    {
        if (bytes.Length == 0) throw new InvalidDataException("生成的工作簿为空。");
        string folder = Path.GetDirectoryName(target);
        string temporary = Path.Combine(folder, ".dorm-report-" + Guid.NewGuid().ToString("N") + ".tmp");
        // Write beside the destination so the final move stays on the same volume.
        var file = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None);
        try
        {
            using (file)
            {
                file.Write(bytes, 0, bytes.Length);
                file.Flush(true);
            }
            if (replace) File.Replace(temporary, target, null);
            else File.Move(temporary, target);
        }
        catch
        {
            File.Delete(temporary);
            throw;
        }
    }
}
