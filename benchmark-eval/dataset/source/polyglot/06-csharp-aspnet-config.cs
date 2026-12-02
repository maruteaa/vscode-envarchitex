// C# ASP.NET Core configuration binding
using System;

namespace EnvArchitex.Config
{
    public sealed class AspNetRuntimeSettings
    {
        public string ConnectionString { get; init; } =
            Environment.GetEnvironmentVariable("SQL_CONNECTION_STRING") ?? string.Empty;

        public int ListenPort { get; init; } =
            int.Parse(Environment.GetEnvironmentVariable("ASPNETCORE_PORT") ?? "5000");

        public bool EnableSwagger { get; init; } =
            bool.Parse(Environment.GetEnvironmentVariable("ENABLE_SWAGGER_UI") ?? "false");

        public double RequestTimeoutSec { get; init; } =
            Convert.ToDouble(Environment.GetEnvironmentVariable(@"HTTP_TIMEOUT_SEC") ?? "30");

        // Comment trap: Environment.GetEnvironmentVariable("ASPNET_LEGACY_KEY")
        public string DocsHint => "Set Environment.GetEnvironmentVariable(\"FAKE_CSHARP_KEY\")";
    }
}
