"""Metadata for xcodebuild's cloud-managed Developer ID export."""
import datetime
import plistlib
import sys
from pathlib import Path

archive, team, version, architecture = sys.argv[1:]
metadata = dict(
    ArchiveVersion=2,
    CreationDate=datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None),
    Name="Sorolla",
    SchemeName="Sorolla",
    ApplicationProperties=dict(
        ApplicationPath="Applications/Sorolla.app",
        Architectures=[architecture],
        CFBundleIdentifier="studio.sorolla.desktop",
        CFBundleShortVersionString=version,
        CFBundleVersion=version,
        Team=team,
    ),
)
options = dict(method="developer-id", teamID=team, signingStyle="automatic", destination="upload")
Path(archive, "Info.plist").write_bytes(plistlib.dumps(metadata))
Path(archive + ".plist").write_bytes(plistlib.dumps(options))
